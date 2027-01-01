import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  createAnonymousDataClient,
  createPostgrestDataClient,
  createUserDataClient,
  DataConfigurationError,
  DataRequestError,
  DataResponseError,
  DataSubrequestLimitError,
  DataUnavailableError,
  MAX_SUBREQUESTS_PER_REQUEST,
  resolveDataConfig,
} from '../src/data';
import { createServiceRoleClient } from '../src/cron/service-role-client';

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

const RowSchema = z.object({ Id: z.uuid() });
const row = { Id: '11111111-1111-4111-8111-111111111111' };
const userToken = 'user-jwt-token';
const anonKey = 'anon-key';
const serviceRoleKey = 'service-role-key';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('cliente de datos PostgREST', () => {
  it('consulta una tabla con el JWT del usuario, la clave anon y filtros', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(jsonResponse([row])));
    const client = createUserDataClient(
      { supabaseUrl: 'https://finteam.supabase.co/', anonKey },
      userToken,
      { fetchFn },
    );

    const rows = await client.select(
      'Usuarios',
      { columns: 'Id,Nombre', filters: { Id: `eq.${row.Id}` }, limit: 1 },
      RowSchema,
    );

    expect(rows).toEqual([row]);
    expect(fetchFn).toHaveBeenCalledOnce();
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    const parsedUrl = new URL(requestUrl(url as RequestInfo | URL));
    expect(parsedUrl.origin).toBe('https://finteam.supabase.co');
    expect(parsedUrl.pathname).toBe('/rest/v1/Usuarios');
    expect(parsedUrl.searchParams.get('select')).toBe('Id,Nombre');
    expect(parsedUrl.searchParams.get('Id')).toBe(`eq.${row.Id}`);
    expect(parsedUrl.searchParams.get('limit')).toBe('1');

    const headers = init?.headers as Record<string, string>;
    expect(headers['apikey']).toBe(anonKey);
    expect(headers['Authorization']).toBe(`Bearer ${userToken}`);
    expect(headers['Accept']).toBe('application/json');
  });

  it('el cliente público usa la clave anon sin cabecera Authorization', async () => {
    const summary = {
      Equipo: 'Hogar',
      Invitador: 'Ana Admin',
      EmailEnmascarado: 'i***@example.com',
      Estado: 'PENDIENTE',
    };
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(jsonResponse(summary)));
    const client = createAnonymousDataClient(
      { supabaseUrl: 'https://finteam.supabase.co', anonKey },
      { fetchFn },
    );

    await client.rpc(
      'consultar_invitacion',
      { token_hash: 'a'.repeat(64) },
      z.object({
        Equipo: z.string(),
        Invitador: z.string(),
        EmailEnmascarado: z.string(),
        Estado: z.string(),
      }),
    );

    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(requestUrl(url as RequestInfo | URL)).toBe(
      'https://finteam.supabase.co/rest/v1/rpc/consultar_invitacion',
    );
    const headers = init?.headers as Record<string, string>;
    expect(headers['apikey']).toBe(anonKey);
    expect(headers['Authorization']).toBeUndefined();
  });

  it('invoca funciones RPC con POST y cuerpo JSON', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(jsonResponse(row)));
    const client = createUserDataClient(
      { supabaseUrl: 'https://finteam.supabase.co', anonKey },
      userToken,
      {
        fetchFn,
      },
    );

    const result = await client.rpc('crear_equipo', { nombre: 'Hogar' }, RowSchema);

    expect(result).toEqual(row);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(requestUrl(url as RequestInfo | URL)).toBe(
      'https://finteam.supabase.co/rest/v1/rpc/crear_equipo',
    );
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ nombre: 'Hogar' }));
    expect((init?.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it(`corta al superar ${MAX_SUBREQUESTS_PER_REQUEST} subrequests por petición`, async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(jsonResponse([row])));
    const client = createPostgrestDataClient({
      supabaseUrl: 'https://finteam.supabase.co',
      apiKey: anonKey,
      bearerToken: userToken,
      fetchFn,
    });

    for (let index = 0; index < MAX_SUBREQUESTS_PER_REQUEST; index += 1) {
      await expect(client.select('Usuarios', { columns: 'Id' }, RowSchema)).resolves.toEqual([row]);
    }
    await expect(client.select('Usuarios', { columns: 'Id' }, RowSchema)).rejects.toBeInstanceOf(
      DataSubrequestLimitError,
    );
    expect(fetchFn).toHaveBeenCalledTimes(MAX_SUBREQUESTS_PER_REQUEST);
    expect(client.requestCount).toBe(MAX_SUBREQUESTS_PER_REQUEST);
  });

  it('traduce errores sin filtrar el JWT ni las cabeceras', async () => {
    const requestError = createUserDataClient(
      { supabaseUrl: 'https://finteam.supabase.co', anonKey },
      userToken,
      {
        fetchFn: vi.fn<typeof fetch>(() =>
          Promise.resolve(jsonResponse({ message: userToken }, 500)),
        ),
      },
    );
    await expect(
      requestError.select('Usuarios', { columns: 'Id' }, RowSchema),
    ).rejects.toMatchObject({
      name: 'DataRequestError',
      status: 500,
    });
    await expect(requestError.select('Usuarios', { columns: 'Id' }, RowSchema)).rejects.not.toThrow(
      userToken,
    );

    const networkError = createUserDataClient(
      { supabaseUrl: 'https://finteam.supabase.co', anonKey },
      userToken,
      { fetchFn: vi.fn<typeof fetch>(() => Promise.reject(new Error(`fallo con ${userToken}`))) },
    );
    await expect(
      networkError.select('Usuarios', { columns: 'Id' }, RowSchema),
    ).rejects.toBeInstanceOf(DataUnavailableError);

    const badResponse = createUserDataClient(
      { supabaseUrl: 'https://finteam.supabase.co', anonKey },
      userToken,
      { fetchFn: vi.fn<typeof fetch>(() => Promise.resolve(jsonResponse({ Id: 'no-uuid' }))) },
    );
    await expect(
      badResponse.select('Usuarios', { columns: 'Id' }, RowSchema),
    ).rejects.toBeInstanceOf(DataResponseError);
  });

  it('exige URL y clave anon en el entorno del módulo HTTP', () => {
    expect(() => resolveDataConfig({ SUPABASE_URL: 'https://finteam.supabase.co' })).toThrow(
      DataConfigurationError,
    );
    expect(() => resolveDataConfig({ SUPABASE_ANON_KEY: anonKey })).toThrow(DataConfigurationError);
    expect(
      resolveDataConfig({
        SUPABASE_URL: ' https://finteam.supabase.co/ ',
        SUPABASE_ANON_KEY: ` ${anonKey} `,
      }),
    ).toEqual({ supabaseUrl: 'https://finteam.supabase.co', anonKey });
  });

  it('el módulo del cron puede crear su cliente con service role aislado', async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(jsonResponse([row])));
    const client = createServiceRoleClient(
      { SUPABASE_URL: 'https://finteam.supabase.co', SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey },
      { fetchFn },
    );

    await client.select('Usuarios', { columns: 'Id' }, RowSchema);

    const headers = fetchFn.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers['apikey']).toBe(serviceRoleKey);
    expect(headers['Authorization']).toBe(`Bearer ${serviceRoleKey}`);
    expect(() => createServiceRoleClient({ SUPABASE_URL: 'https://finteam.supabase.co' })).toThrow(
      DataConfigurationError,
    );
  });
});

describe('errores de datos', () => {
  it('DataRequestError conserva el estado HTTP', () => {
    const error = new DataRequestError(404);
    expect(error.status).toBe(404);
    expect(error.name).toBe('DataRequestError');
  });

  it('DataRequestError extrae un motivo de dominio seguro del cuerpo PostgREST', async () => {
    const client = createUserDataClient(
      { supabaseUrl: 'https://finteam.supabase.co', anonKey },
      userToken,
      {
        fetchFn: vi.fn<typeof fetch>(() =>
          Promise.resolve(
            jsonResponse({ code: 'P0001', message: 'limite_equipos', details: null }, 400),
          ),
        ),
      },
    );

    await expect(client.rpc('crear_equipo', { nombre: 'Hogar' }, RowSchema)).rejects.toMatchObject({
      name: 'DataRequestError',
      status: 400,
      reason: 'limite_equipos',
    });

    const unsafeClient = createUserDataClient(
      { supabaseUrl: 'https://finteam.supabase.co', anonKey },
      userToken,
      {
        fetchFn: vi.fn<typeof fetch>(() =>
          Promise.resolve(jsonResponse({ message: `Bearer ${userToken}` }, 400)),
        ),
      },
    );

    await expect(
      unsafeClient.rpc('crear_equipo', { nombre: 'Hogar' }, RowSchema),
    ).rejects.toMatchObject({
      name: 'DataRequestError',
      reason: undefined,
    });
  });

  it('DataRequestError conserva el detalle acotado de PostgREST', async () => {
    const client = createUserDataClient(
      { supabaseUrl: 'https://finteam.supabase.co', anonKey },
      userToken,
      {
        fetchFn: vi.fn<typeof fetch>(() =>
          Promise.resolve(
            jsonResponse(
              {
                code: 'P0001',
                message: 'correo_no_coincide',
                details: 'i***@example.com',
              },
              400,
            ),
          ),
        ),
      },
    );

    await expect(
      client.rpc('aceptar_invitacion', { token_hash: 'a'.repeat(64) }, RowSchema),
    ).rejects.toMatchObject({
      name: 'DataRequestError',
      status: 400,
      reason: 'correo_no_coincide',
      details: 'i***@example.com',
    });
  });
});
