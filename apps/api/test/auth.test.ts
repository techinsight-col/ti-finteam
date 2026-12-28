import { beforeAll, describe, expect, it, vi, type Mock } from 'vitest';
import { MeResponseSchema, ProblemDetailsSchema, type ProblemDetails } from '@finteam/contracts';
import { createApp, type ApiBindings, type CreateAppOptions } from '../src/app';
import type { DataClient } from '../src/data';

const allowedOrigin = 'https://finteam-shell-dev.pages.dev';
const supabaseUrl = 'https://finteam-test.supabase.co';
const issuer = `${supabaseUrl}/auth/v1`;
const jwksUrl = `${supabaseUrl}/auth/v1/.well-known/jwks.json`;
const NOW_MS = Date.UTC(2026, 11, 27, 12, 0, 0);
const NOW_SECONDS = NOW_MS / 1000;

const testEnv: ApiBindings = {
  APP_ENV: 'dev',
  APP_VERSION: '0.1.0',
  ALLOWED_ORIGINS: allowedOrigin,
  SUPABASE_URL: supabaseUrl,
  SUPABASE_ANON_KEY: 'sb_publishable_test',
  SUPABASE_JWT_ISSUER: issuer,
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function decodeJwtPayload(token: string): Record<string, unknown> {
  const segment = token.split('.')[1] ?? '';
  const padded = segment
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(segment.length / 4) * 4, '=');
  return JSON.parse(atob(padded)) as Record<string, unknown>;
}

function createStubDataClient(accessToken: string): DataClient {
  const sub = decodeJwtPayload(accessToken)['sub'];
  const select: DataClient['select'] = (_table, query) => {
    if (typeof sub !== 'string' || !UUID_PATTERN.test(sub)) {
      return Promise.resolve([]);
    }
    if (query.filters?.['Id'] !== `eq.${sub}`) {
      return Promise.resolve([]);
    }
    return Promise.resolve([
      {
        Id: sub,
        Nombre: 'Ana Prueba',
        Email: 'ana@example.com',
        Avatar: 'https://example.com/ana.png',
      },
    ] as never);
  };
  const rpc: DataClient['rpc'] = () =>
    Promise.reject(new Error('rpc no esperado en las pruebas de /me'));
  return { select, rpc };
}

interface TestKeyPair {
  readonly kid: string;
  readonly privateKey: CryptoKey;
  readonly publicJwk: JsonWebKey & { kid: string; alg: string; use: string };
}

let primaryKey: TestKeyPair;
let rotatedKey: TestKeyPair;
let attackerKey: TestKeyPair;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeJson(value: unknown): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function publicJwk(
  jwk: JsonWebKey,
  kid: string,
): JsonWebKey & { kid: string; alg: string; use: string } {
  return { ...jwk, kid, alg: 'ES256', use: 'sig' };
}

async function generateKey(kid: string): Promise<TestKeyPair> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const exported = await crypto.subtle.exportKey('jwk', pair.publicKey);
  return {
    kid,
    privateKey: pair.privateKey,
    publicJwk: publicJwk(exported, kid),
  };
}

async function signJwt(
  payload: Record<string, unknown>,
  options: {
    readonly header?: Record<string, unknown>;
    readonly privateKey?: CryptoKey;
  } = {},
): Promise<string> {
  const header = options.header ?? { alg: 'ES256', typ: 'JWT', kid: primaryKey.kid };
  const signingInput = `${encodeJson(header)}.${encodeJson(payload)}`;
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    options.privateKey ?? primaryKey.privateKey,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${toBase64Url(new Uint8Array(signature))}`;
}

function validPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    sub: '11111111-1111-4111-8111-111111111111',
    email: 'ana@example.com',
    email_verified: true,
    aud: 'authenticated',
    iss: issuer,
    iat: NOW_SECONDS - 60,
    exp: NOW_SECONDS + 3600,
    user_metadata: {
      full_name: 'Ana Prueba',
      avatar_url: 'https://example.com/ana.png',
    },
    ...overrides,
  };
}

function jwksResponse(keys: unknown[]): Response {
  return new Response(JSON.stringify({ keys }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

interface TestAppOptions {
  readonly nowMs?: number;
  readonly keys?: unknown[];
  readonly fetchFn?: Mock<typeof fetch>;
  readonly jwksCacheTtlMs?: number;
  readonly unknownKidCooldownMs?: number;
}

function createTestApp(options: TestAppOptions = {}) {
  let currentNow = options.nowMs ?? NOW_MS;
  const fetchFn: Mock<typeof fetch> =
    options.fetchFn ??
    vi.fn<typeof fetch>(() =>
      Promise.resolve(jwksResponse(options.keys ?? [primaryKey.publicJwk])),
    );
  const appOptions: CreateAppOptions = {
    fetchFn,
    now: () => currentNow,
    createDataClient: ({ accessToken }) => createStubDataClient(accessToken),
    ...(options.jwksCacheTtlMs === undefined ? {} : { jwksCacheTtlMs: options.jwksCacheTtlMs }),
    ...(options.unknownKidCooldownMs === undefined
      ? {}
      : { unknownKidCooldownMs: options.unknownKidCooldownMs }),
  };
  return {
    app: createApp(appOptions),
    fetchFn,
    advanceNow: (ms: number) => {
      currentNow += ms;
    },
  };
}

async function callMe(
  app: ReturnType<typeof createApp>,
  token?: string,
  env: ApiBindings = testEnv,
  extraHeaders: Record<string, string> = {},
): Promise<Response> {
  const headers: Record<string, string> = { ...extraHeaders };
  if (token !== undefined) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return app.request('https://api.finteam.test/api/v1/me', { headers }, env);
}

async function readProblem(response: Response): Promise<ProblemDetails> {
  expect(response.headers.get('content-type')).toContain('application/problem+json');
  const body = ProblemDetailsSchema.parse(await response.json());
  expect(body.requestId).toBe(response.headers.get('x-request-id'));
  return body;
}

beforeAll(async () => {
  primaryKey = await generateKey('key-1');
  rotatedKey = await generateKey('key-2');
  attackerKey = await generateKey('key-attacker');
});

describe('GET /api/v1/me', () => {
  it('responde 200 con MeResponse cuando el JWT ES256 es válido y cachea el JWKS', async () => {
    const { app, fetchFn } = createTestApp();
    const consoleSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const token = await signJwt(validPayload());

    try {
      const response = await callMe(app, token);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('application/json');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('x-request-id')).toBeTruthy();

      const body = MeResponseSchema.parse(await response.json());
      expect(body).toEqual({
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Ana Prueba',
        email: 'ana@example.com',
        avatar: 'https://example.com/ana.png',
      });

      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(fetchFn.mock.calls[0]?.[0]).toBe(jwksUrl);

      const logs = JSON.stringify(consoleSpy.mock.calls);
      expect(logs).not.toContain(token);
      expect(logs).toContain('auth.verify');
      expect(logs).toContain('"outcome":"ok"');
      const logEntry = consoleSpy.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(logEntry['requestId']).toBe(response.headers.get('x-request-id'));
      expect(typeof logEntry['durationMs']).toBe('number');

      const second = await callMe(app, token);
      expect(second.status).toBe(200);
      expect(fetchFn).toHaveBeenCalledTimes(1);
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it('devuelve 401 con requestId y código token_ausente si no hay token', async () => {
    const { app, fetchFn } = createTestApp();
    const response = await callMe(app);

    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe('Bearer');
    const body = await readProblem(response);
    expect(body.code).toBe('token_ausente');
    expect(body.requestId).toBeTruthy();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('devuelve 401 si la cabecera Authorization no es Bearer', async () => {
    const { app } = createTestApp();
    const response = await callMe(app, undefined, testEnv, {
      Authorization: 'Basic dXNlcjpwYXNz',
    });

    expect(response.status).toBe(401);
    expect((await readProblem(response)).code).toBe('token_ausente');
  });

  it('devuelve 401 con código token_expirado para un token expirado', async () => {
    const { app } = createTestApp();
    const consoleSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const token = await signJwt(validPayload({ exp: NOW_SECONDS - 1 }));

    try {
      const response = await callMe(app, token);
      expect(response.status).toBe(401);
      const body = await readProblem(response);
      expect(body.code).toBe('token_expirado');
      expect(body.title).toBe('Token expirado');

      const logs = JSON.stringify(consoleSpy.mock.calls);
      expect(logs).toContain('"outcome":"token_expirado"');
      expect(logs).not.toContain(token);
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it('devuelve 401 con firma alterada o firmada por otra clave', async () => {
    const { app } = createTestApp();
    const token = await signJwt(validPayload());
    const [header, payload, signature] = token.split('.');
    const alteredSignature = `${signature?.slice(0, 4)}${signature?.charAt(4) === 'A' ? 'B' : 'A'}${signature?.slice(5)}`;
    const altered = `${header}.${payload}.${alteredSignature}`;

    const alteredResponse = await callMe(app, altered);
    expect(alteredResponse.status).toBe(401);
    expect((await readProblem(alteredResponse)).code).toBe('token_invalido');

    const foreignToken = await signJwt(validPayload(), {
      privateKey: attackerKey.privateKey,
    });
    const foreignResponse = await callMe(app, foreignToken);
    expect(foreignResponse.status).toBe(401);
    expect((await readProblem(foreignResponse)).code).toBe('token_invalido');
  });

  it('devuelve 401 con audiencia, emisor, sub o email inválidos o nbf futuro', async () => {
    const { app } = createTestApp();

    const withoutSub = validPayload();
    delete withoutSub['sub'];
    const cases: Record<string, unknown>[] = [
      validPayload({ aud: 'otra-audiencia' }),
      validPayload({ iss: 'https://otro-proyecto.supabase.co/auth/v1' }),
      validPayload({ nbf: NOW_SECONDS + 120 }),
      validPayload({ sub: '' }),
      validPayload({ email: 'no-es-un-email' }),
      withoutSub,
    ];

    for (const payload of cases) {
      const token = await signJwt(payload);
      const response = await callMe(app, token);
      expect(response.status).toBe(401);
      const body = await readProblem(response);
      expect(body.code).toBe('token_invalido');
      expect(body.requestId).toBeTruthy();
    }
  });

  it('rechaza algoritmos no permitidos aunque el token tenga forma válida', async () => {
    const { app, fetchFn } = createTestApp();

    const noneToken = `${encodeJson({ alg: 'none', kid: primaryKey.kid })}.${encodeJson(validPayload())}.`;
    const noneResponse = await callMe(app, noneToken);
    expect(noneResponse.status).toBe(401);
    expect((await readProblem(noneResponse)).code).toBe('token_invalido');

    const hsToken = `${encodeJson({ alg: 'HS256', kid: primaryKey.kid })}.${encodeJson(validPayload())}.${toBase64Url(new Uint8Array([1, 2, 3]))}`;
    const hsResponse = await callMe(app, hsToken);
    expect(hsResponse.status).toBe(401);
    expect((await readProblem(hsResponse)).code).toBe('token_invalido');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('ignora claves simétricas del JWKS y rechaza tokens con kid desconocido', async () => {
    const symmetricKey = {
      kty: 'oct',
      kid: 'key-1',
      alg: 'ES256',
      k: 'c2VjcmV0',
    };
    const { app } = createTestApp({ keys: [symmetricKey] });
    const token = await signJwt(validPayload());

    const response = await callMe(app, token);
    expect(response.status).toBe(401);
    expect((await readProblem(response)).code).toBe('token_invalido');
  });

  it('recarga el JWKS una sola vez ante un kid desconocido con enfriamiento y descubre claves rotadas', async () => {
    let keys: unknown[] = [primaryKey.publicJwk];
    const fetchFn: Mock<typeof fetch> = vi.fn<typeof fetch>(() =>
      Promise.resolve(jwksResponse(keys)),
    );
    const { app, advanceNow } = createTestApp({ fetchFn });
    const firstToken = await signJwt(validPayload(), {
      header: { alg: 'ES256', typ: 'JWT', kid: primaryKey.kid },
    });

    expect((await callMe(app, firstToken)).status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    // Rotación de clave: la API descubre la nueva por su kid sin redesplegar.
    keys = [primaryKey.publicJwk, rotatedKey.publicJwk];
    const rotatedToken = await signJwt(validPayload({ sub: 'rotado' }), {
      header: { alg: 'ES256', typ: 'JWT', kid: rotatedKey.kid },
      privateKey: rotatedKey.privateKey,
    });
    expect((await callMe(app, rotatedToken)).status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(2);

    // Kid desconocido dentro del enfriamiento: no vuelve a descargar el JWKS.
    const unknownToken = await signJwt(validPayload(), {
      header: { alg: 'ES256', typ: 'JWT', kid: 'kid-inexistente' },
    });
    expect((await callMe(app, unknownToken)).status).toBe(401);
    expect((await callMe(app, unknownToken)).status).toBe(401);
    expect(fetchFn).toHaveBeenCalledTimes(2);

    // Pasado el enfriamiento se permite un nuevo intento de recarga.
    advanceNow(30_001);
    expect((await callMe(app, unknownToken)).status).toBe(401);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('comparte una sola descarga del JWKS entre peticiones concurrentes con el mismo kid nuevo', async () => {
    let keys: unknown[] = [primaryKey.publicJwk];
    let releaseRefresh: () => void = () => undefined;
    const fetchFn: Mock<typeof fetch> = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(() => Promise.resolve(jwksResponse(keys)))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            releaseRefresh = () => {
              keys = [primaryKey.publicJwk, rotatedKey.publicJwk];
              resolve(jwksResponse(keys));
            };
          }),
      );
    const { app } = createTestApp({ fetchFn });
    const firstToken = await signJwt(validPayload());
    expect((await callMe(app, firstToken)).status).toBe(200);

    const rotatedToken = await signJwt(validPayload({ sub: 'rotado' }), {
      header: { alg: 'ES256', typ: 'JWT', kid: rotatedKey.kid },
      privateKey: rotatedKey.privateKey,
    });
    const firstPending = callMe(app, rotatedToken);
    const secondPending = callMe(app, rotatedToken);
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    releaseRefresh();

    const [firstResponse, secondResponse] = await Promise.all([firstPending, secondPending]);
    expect(firstResponse.status).toBe(200);
    expect(secondResponse.status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('respeta el TTL de la caché del JWKS', async () => {
    const { app, fetchFn, advanceNow } = createTestApp({ jwksCacheTtlMs: 1_000 });
    const token = await signJwt(validPayload());

    expect((await callMe(app, token)).status).toBe(200);
    expect((await callMe(app, token)).status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    advanceNow(1_001);
    expect((await callMe(app, token)).status).toBe(200);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('responde 503 si no puede obtener el JWKS', async () => {
    const fetchFn: Mock<typeof fetch> = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response(null, { status: 500 })),
    );
    const { app } = createTestApp({ fetchFn });
    const token = await signJwt(validPayload());

    const response = await callMe(app, token);
    expect(response.status).toBe(503);
    const body = await readProblem(response);
    expect(body.code).toBe('autenticacion_no_disponible');
    expect(body.requestId).toBeTruthy();
  });

  it('responde 500 si falta la configuración de Supabase para verificar el token', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { app } = createTestApp();
    const token = await signJwt(validPayload());

    try {
      const response = await callMe(app, token, { APP_ENV: 'dev' });
      expect(response.status).toBe(500);
      const body = await readProblem(response);
      expect(body.title).toBe('Error interno');
      expect(JSON.stringify(body)).not.toContain(token);
    } finally {
      consoleError.mockRestore();
    }
  });

  it('incluye cabeceras CORS en el 401 para el origen permitido', async () => {
    const { app } = createTestApp();
    const response = await callMe(app, undefined, testEnv, { Origin: allowedOrigin });

    expect(response.status).toBe(401);
    expect(response.headers.get('access-control-allow-origin')).toBe(allowedOrigin);
  });

  it('nunca registra el JWT en consola al autenticar o rechazar', async () => {
    const { app } = createTestApp();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const validToken = await signJwt(validPayload());
    const expiredToken = await signJwt(validPayload({ exp: NOW_SECONDS - 1 }));

    try {
      expect((await callMe(app, validToken)).status).toBe(200);
      expect((await callMe(app, expiredToken)).status).toBe(401);
      expect((await callMe(app, `${validToken}x`)).status).toBe(401);

      const allLogs = JSON.stringify([
        ...consoleInfo.mock.calls,
        ...consoleError.mock.calls,
        ...consoleLog.mock.calls,
        ...consoleWarn.mock.calls,
      ]);
      expect(allLogs).not.toContain(validToken);
      expect(allLogs).not.toContain(expiredToken);
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
      consoleLog.mockRestore();
      consoleWarn.mockRestore();
    }
  });
});
