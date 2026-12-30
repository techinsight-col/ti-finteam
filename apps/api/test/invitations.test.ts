import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CreateInvitationResponseSchema,
  ProblemDetailsSchema,
  type ProblemDetails,
} from '@finteam/contracts';
import { createApp, type ApiBindings } from '../src/app';
import { DataRequestError, type DataClient, type SelectQuery } from '../src/data';
import { hashInvitationToken } from '../src/invitations/token';

const allowedOrigin = 'https://finteam-shell-dev.pages.dev';
const supabaseUrl = 'https://finteam-test.supabase.co';
const issuer = `${supabaseUrl}/auth/v1`;
const anonKey = 'sb_publishable_test';
const NOW_MS = Date.UTC(2026, 11, 30, 12, 0, 0);
const USER_ID = '11111111-1111-4111-8111-111111111111';
const TEAM_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const INVITATION_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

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

async function signJwt(sub = USER_ID): Promise<string> {
  const header = { alg: 'ES256', typ: 'JWT', kid: keyPair.kid };
  const payload = {
    sub,
    email: 'ana@example.com',
    email_verified: true,
    aud: 'authenticated',
    iss: issuer,
    iat: NOW_MS / 1000 - 60,
    exp: NOW_MS / 1000 + 3600,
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

interface StubCalls {
  readonly rpc: { fn: string; args: Readonly<Record<string, unknown>> }[];
  readonly select: { table: string; query: SelectQuery }[];
}

function createStubDataClient(
  options: {
    readonly rpc?: DataClient['rpc'];
    readonly select?: DataClient['select'];
    readonly calls?: StubCalls;
  } = {},
): DataClient {
  const calls = options.calls ?? { rpc: [], select: [] };
  return {
    rpc: async (fn, args, schema) => {
      calls.rpc.push({ fn, args });
      if (options.rpc) {
        return options.rpc(fn, args, schema);
      }
      throw new Error('rpc no esperado');
    },
    select: async (table, query, schema) => {
      calls.select.push({ table, query });
      if (options.select) {
        return options.select(table, query, schema);
      }
      throw new Error('select no esperado');
    },
  };
}

function createTestApp(data: DataClient, fetchFn?: typeof fetch) {
  const jwksFetch =
    fetchFn ??
    vi.fn<typeof fetch>((input) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('jwks')) {
        return Promise.resolve(jwksResponse());
      }
      return Promise.reject(new Error('fetch inesperado'));
    });
  return createApp({
    fetchFn: jwksFetch,
    now: () => NOW_MS,
    createDataClient: () => data,
  });
}

function createInvitationRow(overrides: Record<string, unknown> = {}) {
  return {
    Id: INVITATION_ID,
    EquipoId: TEAM_ID,
    Email: 'invitado@example.com',
    InvitadoPor: USER_ID,
    TokenHash: 'a'.repeat(64),
    Estado: 'PENDIENTE',
    FechaExpiracion: '2027-01-06T12:00:00.000Z',
    FechaRespuesta: null,
    FechaCreacion: '2026-12-30T12:00:00.000Z',
    FechaActualizacion: '2026-12-30T12:00:00.000Z',
    ...overrides,
  };
}

async function readProblem(response: Response): Promise<ProblemDetails> {
  expect(response.headers.get('content-type')).toContain('application/problem+json');
  return ProblemDetailsSchema.parse(await response.json());
}

async function postInvitation(
  app: ReturnType<typeof createApp>,
  token: string,
  body: unknown,
  teamId = TEAM_ID,
): Promise<Response> {
  return app.request(
    `https://api.finteam.test/api/v1/teams/${teamId}/invitations`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    },
    testEnv,
  );
}

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  keyPair = {
    kid: 'key-invitations',
    privateKey: pair.privateKey,
    publicJwk: { ...jwk, kid: 'key-invitations', alg: 'ES256', use: 'sig' },
  };
});

describe('POST /api/v1/teams/:id/invitations', () => {
  it('crea la invitación con correo normalizado, hash SHA-256 y enlace de 256 bits una sola vez', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      rpc: () => Promise.resolve(createInvitationRow() as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await postInvitation(app, token, { email: '  Invitado@Example.COM  ' });

      expect(response.status).toBe(201);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const body = CreateInvitationResponseSchema.parse(await response.json());
      expect(body).toMatchObject({
        id: INVITATION_ID,
        teamId: TEAM_ID,
        email: 'invitado@example.com',
        status: 'PENDIENTE',
      });
      expect(body.link).toMatch(
        /^https:\/\/finteam-shell-dev\.pages\.dev\/invitar\/[A-Za-z0-9_-]{43}$/,
      );

      const rawToken = body.link.split('/').pop() ?? '';
      expect(calls.rpc).toHaveLength(1);
      expect(calls.rpc[0]).toEqual({
        fn: 'crear_invitacion',
        args: {
          equipo: TEAM_ID,
          email: 'invitado@example.com',
          token_hash: await hashInvitationToken(rawToken),
          expira: '2027-01-06T12:00:00.000Z',
        },
      });
      expect(calls.select).toEqual([]);
      expect(JSON.stringify(calls.rpc)).not.toContain(rawToken);
      expect(JSON.stringify(body)).not.toContain(await hashInvitationToken(rawToken));

      const metric = consoleInfo.mock.calls
        .map((call) => call[1] as Record<string, unknown> | undefined)
        .find((entry) => entry?.['event'] === 'http.request');
      expect(metric).toMatchObject({
        event: 'http.request',
        method: 'POST',
        endpoint: '/api/v1/teams/:id/invitations',
        status: 201,
        requestId: response.headers.get('x-request-id'),
      });
      expect(typeof metric?.['durationMs']).toBe('number');
      const logs = JSON.stringify(consoleInfo.mock.calls);
      expect(logs).not.toContain(token);
      expect(logs).not.toContain(rawToken);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 400 indicando el campo email si el correo es inválido o supera 254 caracteres', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({ calls });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      for (const email of ['', 'no-es-correo', `${'a'.repeat(243)}@example.com`]) {
        const response = await postInvitation(app, token, { email });

        expect(response.status).toBe(400);
        const body = await readProblem(response);
        expect(body.title).toBe('Solicitud inválida');
        expect(body.requestId).toBe(response.headers.get('x-request-id'));
        expect(body.errors?.[0]?.path).toBe('email');
      }
      expect(calls.rpc).toEqual([]);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 400 si el id del equipo no es UUID o falta el correo', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({ calls });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const badId = await postInvitation(app, token, { email: 'ana@example.com' }, 'no-es-uuid');
      expect(badId.status).toBe(400);
      expect((await readProblem(badId)).errors?.[0]?.path).toBe('id');

      const missingEmail = await postInvitation(app, token, {});
      expect(missingEmail.status).toBe(400);
      expect((await readProblem(missingEmail)).errors?.[0]?.path).toBe('email');
      expect(calls.rpc).toEqual([]);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 401 sin token antes de crear el cliente de datos', async () => {
    const factory = vi.fn(() => createStubDataClient());
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(jwksResponse()));
    const app = createApp({ fetchFn, now: () => NOW_MS, createDataClient: factory });

    const response = await app.request(
      `https://api.finteam.test/api/v1/teams/${TEAM_ID}/invitations`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'ana@example.com' }),
      },
      testEnv,
    );

    expect(response.status).toBe(401);
    expect((await readProblem(response)).code).toBe('token_ausente');
    expect(factory).not.toHaveBeenCalled();
  });

  it.each([
    ['no_autorizado', 403, 'no_autorizado'],
    ['equipo_no_encontrado', 404, 'equipo_no_encontrado'],
    ['equipo_cerrado', 409, 'equipo_cerrado'],
    ['ya_es_integrante', 409, 'ya_es_integrante'],
    ['invitacion_pendiente', 409, 'invitacion_pendiente'],
    ['limite_integrantes', 409, 'limite_integrantes'],
  ])('traduce %s a %i problem+json con el código de dominio', async (reason, status, code) => {
    const data = createStubDataClient({
      rpc: () => Promise.reject(new DataRequestError(400, reason)),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await postInvitation(app, token, { email: 'ana@example.com' });

      expect(response.status).toBe(status);
      const body = await readProblem(response);
      expect(body.status).toBe(status);
      expect(body.code).toBe(code);
      expect(body.requestId).toBe(response.headers.get('x-request-id'));
      expect(JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls])).not.toContain(
        token,
      );
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  });

  it('traduce email_invalido de la base a 400 indicando el campo email', async () => {
    const data = createStubDataClient({
      rpc: () => Promise.reject(new DataRequestError(400, 'email_invalido')),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await postInvitation(app, token, { email: 'ana@example.com' });

      expect(response.status).toBe(400);
      const body = await readProblem(response);
      expect(body.code).toBe('email_invalido');
      expect(body.errors?.[0]?.path).toBe('email');
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('mantiene 503 datos_no_disponibles ante errores de datos no de dominio', async () => {
    const data = createStubDataClient({
      rpc: () => Promise.reject(new DataRequestError(503)),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await postInvitation(app, token, { email: 'ana@example.com' });

      expect(response.status).toBe(503);
      const body = await readProblem(response);
      expect(body.code).toBe('datos_no_disponibles');
      expect(JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls])).not.toContain(
        token,
      );
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  });
});
