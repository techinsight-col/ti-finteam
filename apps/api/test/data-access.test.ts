import { beforeAll, describe, expect, it, vi, type Mock } from 'vitest';
import { MeResponseSchema, ProblemDetailsSchema, type ProblemDetails } from '@finteam/contracts';
import { createApp, type ApiBindings, type CreateAppOptions } from '../src/app';
import { createUserDataClient, DataRequestError, type DataClient } from '../src/data';

const allowedOrigin = 'https://finteam-shell-dev.pages.dev';
const supabaseUrl = 'https://finteam-test.supabase.co';
const issuer = `${supabaseUrl}/auth/v1`;
const jwksUrl = `${supabaseUrl}/auth/v1/.well-known/jwks.json`;
const anonKey = 'sb_publishable_test';
const NOW_MS = Date.UTC(2026, 11, 27, 12, 0, 0);

const testEnv: ApiBindings = {
  APP_ENV: 'dev',
  APP_VERSION: '0.1.0',
  ALLOWED_ORIGINS: allowedOrigin,
  SUPABASE_URL: supabaseUrl,
  SUPABASE_ANON_KEY: anonKey,
  SUPABASE_JWT_ISSUER: issuer,
};

interface TestKeyPair {
  readonly kid: string;
  readonly privateKey: CryptoKey;
  readonly publicJwk: JsonWebKey & { kid: string; alg: string; use: string };
}

let keyPair: TestKeyPair;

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

async function signJwt(sub = '11111111-1111-4111-8111-111111111111'): Promise<string> {
  const header = { alg: 'ES256', typ: 'JWT', kid: keyPair.kid };
  const payload = {
    sub,
    email: 'ana@example.com',
    email_verified: true,
    aud: 'authenticated',
    iss: issuer,
    iat: NOW_MS / 1000 - 60,
    exp: NOW_MS / 1000 + 3600,
    user_metadata: {
      full_name: 'Ana desde JWT',
      avatar_url: 'https://example.com/jwt.png',
    },
  };
  const signingInput = `${encodeJson(header)}.${encodeJson(payload)}`;
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    keyPair.privateKey,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${toBase64Url(new Uint8Array(signature))}`;
}

function jwksResponse(): Response {
  return new Response(JSON.stringify({ keys: [keyPair.publicJwk] }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function profileResponse(Id: string): Response {
  return new Response(
    JSON.stringify([{ Id, Nombre: 'Ana desde DB', Email: 'ana@example.com', Avatar: null }]),
    {
      status: 200,
      headers: { 'content-type': 'application/json' },
    },
  );
}

function createStubClient(rows: unknown[]): DataClient {
  const select: DataClient['select'] = () => Promise.resolve(rows as never);
  const rpc: DataClient['rpc'] = () => Promise.reject(new Error('rpc no esperado'));
  return { select, rpc };
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  keyPair = {
    kid: 'key-data',
    privateKey: pair.privateKey,
    publicJwk: { ...jwk, kid: 'key-data', alg: 'ES256', use: 'sig' },
  };
});

describe('acceso a datos con el JWT del usuario (US-1.5)', () => {
  it('crea un cliente de datos por petición con el JWT del usuario y usa la fila de Supabase', async () => {
    const tokenA = await signJwt('11111111-1111-4111-8111-111111111111');
    const tokenB = await signJwt('22222222-2222-4222-8222-222222222222');
    const seenTokens: string[] = [];
    const fetchFn: Mock<typeof fetch> = vi.fn<typeof fetch>(() => Promise.resolve(jwksResponse()));
    const app = createApp({
      fetchFn,
      now: () => NOW_MS,
      createDataClient: ({ accessToken }) => {
        seenTokens.push(accessToken);
        const sub =
          accessToken === tokenA
            ? '11111111-1111-4111-8111-111111111111'
            : '22222222-2222-4222-8222-222222222222';
        return createStubClient([
          { Id: sub, Nombre: 'Ana desde DB', Email: 'ana@example.com', Avatar: null },
        ]);
      },
    });
    const consoleSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        'https://api.finteam.test/api/v1/me',
        { headers: { Authorization: `Bearer ${tokenA}` } },
        testEnv,
      );
      expect(response.status).toBe(200);
      expect(MeResponseSchema.parse(await response.json())).toEqual({
        id: '11111111-1111-4111-8111-111111111111',
        name: 'Ana desde DB',
        email: 'ana@example.com',
        avatar: null,
      });

      const second = await app.request(
        'https://api.finteam.test/api/v1/me',
        { headers: { Authorization: `Bearer ${tokenB}` } },
        testEnv,
      );
      expect(second.status).toBe(200);
    } finally {
      consoleSpy.mockRestore();
    }

    expect(seenTokens).toEqual([tokenA, tokenB]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('limita las llamadas a Supabase por petición a 3 como máximo', async () => {
    const token = await signJwt();
    const fetchFn: Mock<typeof fetch> = vi.fn<typeof fetch>((input) => {
      const url = requestUrl(input);
      if (url === jwksUrl) {
        return Promise.resolve(jwksResponse());
      }
      return Promise.resolve(profileResponse('11111111-1111-4111-8111-111111111111'));
    });
    const app = createApp({ fetchFn, now: () => NOW_MS });
    const consoleSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const first = await app.request(
        'https://api.finteam.test/api/v1/me',
        { headers: { Authorization: `Bearer ${token}` } },
        testEnv,
      );
      expect(first.status).toBe(200);
      expect(fetchFn).toHaveBeenCalledTimes(2);

      const restCall = fetchFn.mock.calls.find(([input]) =>
        requestUrl(input).includes('/rest/v1/'),
      );
      const restInit = restCall?.[1];
      const headers = restInit?.headers as Record<string, string>;
      expect(headers['apikey']).toBe(anonKey);
      expect(headers['Authorization']).toBe(`Bearer ${token}`);

      const second = await app.request(
        'https://api.finteam.test/api/v1/me',
        { headers: { Authorization: `Bearer ${token}` } },
        testEnv,
      );
      expect(second.status).toBe(200);
      expect(fetchFn).toHaveBeenCalledTimes(3);
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it('responde 503 problem+json si Supabase falla sin filtrar el JWT', async () => {
    const token = await signJwt();
    const fetchFn: Mock<typeof fetch> = vi.fn<typeof fetch>(() => Promise.resolve(jwksResponse()));
    const app = createApp({
      fetchFn,
      now: () => NOW_MS,
      createDataClient: () => {
        const select: DataClient['select'] = () => Promise.reject(new DataRequestError(503));
        const rpc: DataClient['rpc'] = () => Promise.reject(new Error('rpc no esperado'));
        return { select, rpc };
      },
    });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        'https://api.finteam.test/api/v1/me',
        { headers: { Authorization: `Bearer ${token}` } },
        testEnv,
      );
      expect(response.status).toBe(503);
      expect(response.headers.get('content-type')).toContain('application/problem+json');
      const body: ProblemDetails = ProblemDetailsSchema.parse(await response.json());
      expect(body.code).toBe('datos_no_disponibles');
      expect(body.requestId).toBe(response.headers.get('x-request-id'));
      expect(JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls])).not.toContain(
        token,
      );
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  });

  it('responde 500 si falta SUPABASE_ANON_KEY en el entorno HTTP', async () => {
    const token = await signJwt();
    const fetchFn: Mock<typeof fetch> = vi.fn<typeof fetch>(() => Promise.resolve(jwksResponse()));
    const app = createApp({ fetchFn, now: () => NOW_MS });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        'https://api.finteam.test/api/v1/me',
        { headers: { Authorization: `Bearer ${token}` } },
        { ...testEnv, SUPABASE_ANON_KEY: undefined },
      );
      expect(response.status).toBe(500);
      const body = ProblemDetailsSchema.parse(await response.json());
      expect(body.title).toBe('Error interno');
      expect(JSON.stringify(body)).not.toContain(token);
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  });

  it('cada petición nueva crea un cliente con presupuesto propio', async () => {
    const factory = vi.fn<NonNullable<CreateAppOptions['createDataClient']>>(({ accessToken }) => {
      const client = createUserDataClient({ supabaseUrl, anonKey }, accessToken, {
        fetchFn: vi.fn<typeof fetch>(() =>
          Promise.resolve(profileResponse('11111111-1111-4111-8111-111111111111')),
        ),
      });
      return client;
    });
    const token = await signJwt();
    const fetchFn: Mock<typeof fetch> = vi.fn<typeof fetch>(() => Promise.resolve(jwksResponse()));
    const app = createApp({ fetchFn, now: () => NOW_MS, createDataClient: factory });
    const consoleSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      for (let index = 0; index < 4; index += 1) {
        const response = await app.request(
          'https://api.finteam.test/api/v1/me',
          { headers: { Authorization: `Bearer ${token}` } },
          testEnv,
        );
        expect(response.status).toBe(200);
      }
    } finally {
      consoleSpy.mockRestore();
    }

    expect(factory).toHaveBeenCalledTimes(4);
  });
});
