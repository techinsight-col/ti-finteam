import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { HEARTBEAT_CRON, runHeartbeat } from '../src/cron';

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serviceRoleKey = 'service-role-heartbeat-test-key';
const supabaseUrl = 'https://finteam-test.supabase.co';
const cronEnv = {
  APP_ENV: 'dev',
  APP_VERSION: '0.1.0',
  ALLOWED_ORIGINS: 'https://finteam-shell-dev.pages.dev',
  SUPABASE_URL: supabaseUrl,
  SUPABASE_ANON_KEY: 'sb_publishable_test',
  SUPABASE_JWT_ISSUER: `${supabaseUrl}/auth/v1`,
  SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey,
};

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function parseJsonc(content: string): unknown {
  const withoutComments = content
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');
  const withoutTrailingCommas = withoutComments.replace(/,\s*([}\]])/g, '$1');
  return JSON.parse(withoutTrailingCommas);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Cron Trigger único de latido (US-1.18)', () => {
  it('declara un único Cron Trigger diario a las 11:00 UTC en cada entorno', async () => {
    const content = await readFile(path.join(apiRoot, 'wrangler.jsonc'), 'utf8');
    const config = parseJsonc(content) as {
      triggers?: { crons?: string[] };
      env?: Record<string, { triggers?: { crons?: string[] } }>;
    };

    expect(HEARTBEAT_CRON).toBe('0 11 * * *');
    expect(config.triggers?.crons).toEqual(['0 11 * * *']);
    expect(config.env?.['dev']?.triggers?.crons).toEqual(['0 11 * * *']);
    expect(config.env?.['production']?.triggers?.crons).toEqual(['0 11 * * *']);
  });

  it('el Worker expone fetch y scheduled, y el latido hace una sola lectura con service role', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(jsonResponse([])));
    vi.stubGlobal('fetch', fetchFn);
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(typeof worker.fetch).toBe('function');
    expect(typeof worker.scheduled).toBe('function');

    await worker.scheduled({ cron: HEARTBEAT_CRON } as ScheduledController, cronEnv);

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    const parsedUrl = new URL(requestUrl(url as RequestInfo | URL));
    expect(parsedUrl.origin).toBe(supabaseUrl);
    expect(parsedUrl.pathname).toBe('/rest/v1/Usuarios');
    expect(parsedUrl.searchParams.get('select')).toBe('Id');
    expect(parsedUrl.searchParams.get('limit')).toBe('1');
    expect(init?.method).toBe('GET');

    const headers = init?.headers as Record<string, string>;
    expect(headers['apikey']).toBe(serviceRoleKey);
    expect(headers['Authorization']).toBe(`Bearer ${serviceRoleKey}`);

    expect(consoleError).not.toHaveBeenCalled();
    const heartbeatPayload = consoleInfo.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(heartbeatPayload).toMatchObject({
      event: 'cron.heartbeat',
      result: 'ok',
      cron: HEARTBEAT_CRON,
    });
    expect(typeof heartbeatPayload['cpuMs']).toBe('number');
    const logged = JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls]);
    expect(logged).not.toContain(serviceRoleKey);
  });

  it('registra el fallo del latido sin lanzar errores ni afectar a la API', async () => {
    const fetchFn = vi.fn<typeof fetch>(() =>
      Promise.resolve(jsonResponse({ message: serviceRoleKey }, 503)),
    );
    vi.stubGlobal('fetch', fetchFn);
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(
      worker.scheduled({ cron: HEARTBEAT_CRON } as ScheduledController, cronEnv),
    ).resolves.toBeUndefined();

    const errorPayload = consoleError.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(errorPayload).toMatchObject({
      event: 'cron.heartbeat',
      result: 'error',
    });
    expect(typeof errorPayload['cpuMs']).toBe('number');
    const logged = JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls]);
    expect(logged).not.toContain(serviceRoleKey);

    const health = await worker.fetch(
      new Request('https://api.finteam.test/api/v1/health'),
      cronEnv,
      {} as ExecutionContext,
    );
    expect(health.status).toBe(200);
  });

  it('registra configuración incompleta como fallo del latido sin hacer peticiones', async () => {
    const fetchFn = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchFn);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await runHeartbeat({ SUPABASE_URL: supabaseUrl });

    expect(result.ok).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
    const errorPayload = consoleError.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(errorPayload).toMatchObject({ result: 'error', errorName: 'DataConfigurationError' });
  });

  it('mide el CPU de la ejecución del latido', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() => Promise.resolve(jsonResponse([]))),
    );
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const times = [10, 12.4];
    let index = 0;

    const result = await runHeartbeat(cronEnv, {
      now: () => times[index++] ?? 12.4,
    });

    expect(result).toEqual({ ok: true, cpuMs: 2.4 });
    const infoPayload = consoleInfo.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(infoPayload).toMatchObject({ result: 'ok', cpuMs: 2.4 });
  });
});
