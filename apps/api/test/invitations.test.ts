import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  AcceptInvitationResponseSchema,
  CreateInvitationResponseSchema,
  InvitationSchema,
  ProblemDetailsSchema,
  PublicInvitationSchema,
  RejectInvitationResponseSchema,
  TeamInvitationListResponseSchema,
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

async function signJwt(sub = USER_ID, overrides: Record<string, unknown> = {}): Promise<string> {
  const header = { alg: 'ES256', typ: 'JWT', kid: keyPair.kid };
  const payload = {
    sub,
    email: 'ana@example.com',
    email_verified: true,
    aud: 'authenticated',
    iss: issuer,
    iat: NOW_MS / 1000 - 60,
    exp: NOW_MS / 1000 + 3600,
    ...overrides,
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

async function getInvitations(
  app: ReturnType<typeof createApp>,
  token: string,
  teamId = TEAM_ID,
): Promise<Response> {
  return app.request(
    `https://api.finteam.test/api/v1/teams/${teamId}/invitations`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    },
    testEnv,
  );
}

async function deleteInvitation(
  app: ReturnType<typeof createApp>,
  token: string,
  invitationId = INVITATION_ID,
  teamId = TEAM_ID,
): Promise<Response> {
  return app.request(
    `https://api.finteam.test/api/v1/teams/${teamId}/invitations/${invitationId}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    },
    testEnv,
  );
}

function createListedInvitationRow(overrides: Record<string, unknown> = {}) {
  return {
    Id: INVITATION_ID,
    EquipoId: TEAM_ID,
    Email: 'invitado@example.com',
    Estado: 'PENDIENTE',
    FechaExpiracion: '2027-01-06T12:00:00.000Z',
    FechaCreacion: '2026-12-30T10:00:00.000Z',
    Usuarios: {
      Id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      Nombre: 'Ana Admin',
      Email: 'ana@example.com',
    },
    ...overrides,
  };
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

describe('GET /api/v1/teams/:id/invitations', () => {
  it('lista invitaciones para un administrador, muestra EXPIRADA a las vencidas y ordena por creación', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      select: (table) => {
        if (table === 'IntegrantesEquipo') {
          return Promise.resolve([{ Rol: 'ADMIN', Estado: 'ACTIVO' }] as never);
        }
        return Promise.resolve([
          createListedInvitationRow({
            Id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
            Email: 'vencida@example.com',
            FechaExpiracion: '2026-12-29T12:00:00.000Z',
            FechaCreacion: '2026-12-22T10:00:00.000Z',
          }),
          createListedInvitationRow(),
        ] as never);
      },
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await getInvitations(app, token);

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const body = TeamInvitationListResponseSchema.parse(await response.json());
      expect(body).toHaveLength(2);
      expect(body[0]).toEqual({
        id: INVITATION_ID,
        teamId: TEAM_ID,
        email: 'invitado@example.com',
        status: 'PENDIENTE',
        expiresAt: '2027-01-06T12:00:00.000Z',
        createdAt: '2026-12-30T10:00:00.000Z',
        invitedBy: {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          name: 'Ana Admin',
          email: 'ana@example.com',
        },
      });
      expect(body[1]?.status).toBe('EXPIRADA');
      expect(calls.rpc).toEqual([]);
      expect(calls.select).toHaveLength(2);
      expect(calls.select[0]?.table).toBe('IntegrantesEquipo');
      expect(calls.select[0]?.query.filters).toEqual({
        EquipoId: `eq.${TEAM_ID}`,
        UsuarioId: `eq.${USER_ID}`,
      });
      expect(calls.select[1]?.table).toBe('Invitaciones');
      expect(calls.select[1]?.query.filters).toEqual({ EquipoId: `eq.${TEAM_ID}` });

      const metric = consoleInfo.mock.calls
        .map((call) => call[1] as Record<string, unknown> | undefined)
        .find((entry) => entry?.['event'] === 'http.request');
      expect(metric).toMatchObject({
        event: 'http.request',
        method: 'GET',
        endpoint: '/api/v1/teams/:id/invitations',
        status: 200,
      });
      const logs = JSON.stringify(consoleInfo.mock.calls);
      expect(logs).not.toContain(token);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 403 a un integrante no administrador sin consultar las invitaciones', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      select: () => Promise.resolve([{ Rol: 'INTEGRANTE', Estado: 'ACTIVO' }] as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await getInvitations(app, token);
      expect(response.status).toBe(403);
      expect((await readProblem(response)).code).toBe('no_autorizado');
      expect(calls.select).toHaveLength(1);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 404 a un usuario ajeno o retirado', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      select: () => Promise.resolve([] as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await getInvitations(app, token);
      expect(response.status).toBe(404);
      expect((await readProblem(response)).code).toBe('equipo_no_encontrado');
      expect(calls.select).toHaveLength(1);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 400 si el id del equipo no es UUID y 401 sin token', async () => {
    const factory = vi.fn(() => createStubDataClient());
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(jwksResponse()));
    const app = createApp({ fetchFn, now: () => NOW_MS, createDataClient: factory });
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const invalid = await getInvitations(app, token, 'no-es-uuid');
      expect(invalid.status).toBe(400);
      expect((await readProblem(invalid)).errors?.[0]?.path).toBe('id');
      factory.mockClear();

      const unauthorized = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/invitations`,
        {},
        testEnv,
      );
      expect(unauthorized.status).toBe(401);
      expect((await readProblem(unauthorized)).code).toBe('token_ausente');
      expect(factory).not.toHaveBeenCalled();
    } finally {
      consoleInfo.mockRestore();
    }
  });
});

describe('GET /api/v1/invitations/:token', () => {
  const RAW_TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd';

  function createPublicTestApp(data: DataClient) {
    return createApp({
      now: () => NOW_MS,
      createPublicDataClient: () => data,
    });
  }

  function getPublicInvitation(app: ReturnType<typeof createApp>, token = RAW_TOKEN) {
    return app.request(
      `https://api.finteam.test/api/v1/invitations/${encodeURIComponent(token)}`,
      {},
      testEnv,
    );
  }

  function pendingRow(overrides: Record<string, unknown> = {}) {
    return {
      Equipo: 'Hogar Finanzas',
      Invitador: 'Ana Admin',
      EmailEnmascarado: 'i***@example.com',
      Estado: 'PENDIENTE',
      ...overrides,
    };
  }

  it('devuelve el resumen público sin sesión, hashea el token y no lo filtra', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const publicData = createStubDataClient({
      calls,
      rpc: () => Promise.resolve(pendingRow() as never),
    });
    const publicFactory = vi.fn(() => publicData);
    const app = createApp({
      now: () => NOW_MS,
      createPublicDataClient: publicFactory,
    });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await getPublicInvitation(app);

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      const body = PublicInvitationSchema.parse(await response.json());
      expect(body).toEqual({
        teamName: 'Hogar Finanzas',
        invitedByName: 'Ana Admin',
        maskedEmail: 'i***@example.com',
        status: 'PENDIENTE',
      });
      expect(publicFactory).toHaveBeenCalledOnce();
      expect(calls.rpc).toEqual([
        {
          fn: 'consultar_invitacion',
          args: { token_hash: await hashInvitationToken(RAW_TOKEN) },
        },
      ]);
      expect(calls.select).toEqual([]);
      expect(JSON.stringify(body)).not.toContain(RAW_TOKEN);
      expect(JSON.stringify(body)).not.toContain(await hashInvitationToken(RAW_TOKEN));
      expect(JSON.stringify(body)).not.toContain('invitado@example.com');

      const metric = consoleInfo.mock.calls
        .map((call) => call[1] as Record<string, unknown> | undefined)
        .find((entry) => entry?.['event'] === 'http.request');
      expect(metric).toMatchObject({
        event: 'http.request',
        method: 'GET',
        endpoint: '/api/v1/invitations/:token',
        status: 200,
      });
      const logs = JSON.stringify(consoleInfo.mock.calls);
      expect(logs).not.toContain(RAW_TOKEN);
      expect(logs).not.toContain(await hashInvitationToken(RAW_TOKEN));
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 404 para token inválido sin llamar a datos y redacta el token', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({ calls });
    const app = createPublicTestApp(data);
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      for (const invalidToken of ['corto', 'token$invalido', 'a'.repeat(257)]) {
        const response = await getPublicInvitation(app, invalidToken);
        expect(response.status).toBe(404);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(response.headers.get('referrer-policy')).toBe('no-referrer');
        const body = await readProblem(response);
        expect(body.code).toBe('invitacion_no_encontrada');
        expect(body.instance).toBe('/api/v1/invitations/{token}');
        expect(JSON.stringify(body)).not.toContain(invalidToken);
      }
      const missing = await app.request(
        'https://api.finteam.test/api/v1/invitations/',
        {},
        testEnv,
      );
      expect(missing.status).toBe(404);
      expect((await readProblem(missing)).instance).toBe('/api/v1/invitations/{token}');
      expect(calls.rpc).toEqual([]);
      expect(calls.select).toEqual([]);
      const logs = JSON.stringify(consoleInfo.mock.calls);
      expect(logs).not.toContain('token$invalido');
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 404 cuando la base informa invitacion_no_encontrada y no filtra el token', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      rpc: () => Promise.reject(new DataRequestError(400, 'invitacion_no_encontrada')),
    });
    const app = createPublicTestApp(data);
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await getPublicInvitation(app);

      expect(response.status).toBe(404);
      const body = await readProblem(response);
      expect(body.code).toBe('invitacion_no_encontrada');
      expect(body.instance).toBe('/api/v1/invitations/{token}');
      expect(JSON.stringify(body)).not.toContain(RAW_TOKEN);
      expect(calls.rpc).toHaveLength(1);

      const logs = JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls]);
      expect(logs).not.toContain(RAW_TOKEN);
      expect(logs).not.toContain(await hashInvitationToken(RAW_TOKEN));
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  });

  it.each([
    ['EXPIRADA', 'invitacion_expirada'],
    ['CANCELADA', 'invitacion_cancelada'],
    ['ACEPTADA', 'invitacion_aceptada'],
    ['RECHAZADA', 'invitacion_rechazada'],
  ])('responde 410 con estado %s y código %s', async (status, code) => {
    const data = createStubDataClient({
      rpc: () => Promise.resolve(pendingRow({ Estado: status }) as never),
    });
    const app = createPublicTestApp(data);
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await getPublicInvitation(app);

      expect(response.status).toBe(410);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      const body = await readProblem(response);
      expect(body.status).toBe(410);
      expect(body.code).toBe(code);
      expect(body.detail).toContain(status);
      expect(body.instance).toBe('/api/v1/invitations/{token}');
      expect(JSON.stringify(body)).not.toContain(RAW_TOKEN);
      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain(RAW_TOKEN);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('mantiene 503 datos_no_disponibles ante fallos de datos y no registra el token', async () => {
    const data = createStubDataClient({
      rpc: () => Promise.reject(new DataRequestError(500)),
    });
    const app = createPublicTestApp(data);
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await getPublicInvitation(app);

      expect(response.status).toBe(503);
      expect((await readProblem(response)).code).toBe('datos_no_disponibles');
      const logs = JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls]);
      expect(logs).not.toContain(RAW_TOKEN);
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  });

  it('responde 500 si falta la configuración pública de datos', async () => {
    const app = createApp({ now: () => NOW_MS });
    const response = await app.request(
      `https://api.finteam.test/api/v1/invitations/${RAW_TOKEN}`,
      {},
      { APP_ENV: 'dev', ALLOWED_ORIGINS: allowedOrigin },
    );

    expect(response.status).toBe(500);
    expect((await readProblem(response)).status).toBe(500);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  });
});

describe('DELETE /api/v1/teams/:id/invitations/:invitationId', () => {
  it('cancela una invitación pendiente mediante cancelar_invitacion y devuelve CANCELADA', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      rpc: () => Promise.resolve(createInvitationRow({ Estado: 'CANCELADA' }) as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await deleteInvitation(app, token);

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const body = InvitationSchema.parse(await response.json());
      expect(body).toEqual({
        id: INVITATION_ID,
        teamId: TEAM_ID,
        email: 'invitado@example.com',
        status: 'CANCELADA',
        expiresAt: '2027-01-06T12:00:00.000Z',
      });
      expect(calls.rpc).toEqual([
        {
          fn: 'cancelar_invitacion',
          args: { equipo: TEAM_ID, invitacion: INVITATION_ID },
        },
      ]);
      expect(calls.select).toEqual([]);

      const metric = consoleInfo.mock.calls
        .map((call) => call[1] as Record<string, unknown> | undefined)
        .find((entry) => entry?.['event'] === 'http.request');
      expect(metric).toMatchObject({
        event: 'http.request',
        method: 'DELETE',
        endpoint: '/api/v1/teams/:id/invitations/:invitationId',
        status: 200,
      });
      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain(token);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it.each([
    ['no_autorizado', 403, 'no_autorizado'],
    ['equipo_no_encontrado', 404, 'equipo_no_encontrado'],
    ['equipo_cerrado', 409, 'equipo_cerrado'],
    ['invitacion_no_encontrada', 404, 'invitacion_no_encontrada'],
    ['invitacion_no_pendiente', 409, 'invitacion_no_pendiente'],
  ])('traduce %s a %i problem+json con el código de dominio', async (reason, status, code) => {
    const data = createStubDataClient({
      rpc: () => Promise.reject(new DataRequestError(400, reason)),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await deleteInvitation(app, token);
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

  it('responde 400 si el id de la invitación no es UUID y 401 sin token', async () => {
    const factory = vi.fn(() => createStubDataClient());
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(jwksResponse()));
    const app = createApp({ fetchFn, now: () => NOW_MS, createDataClient: factory });
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const invalid = await deleteInvitation(app, token, 'no-es-uuid');
      expect(invalid.status).toBe(400);
      expect((await readProblem(invalid)).errors?.[0]?.path).toBe('invitationId');
      factory.mockClear();

      const unauthorized = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/invitations/${INVITATION_ID}`,
        { method: 'DELETE' },
        testEnv,
      );
      expect(unauthorized.status).toBe(401);
      expect((await readProblem(unauthorized)).code).toBe('token_ausente');
      expect(factory).not.toHaveBeenCalled();
    } finally {
      consoleInfo.mockRestore();
    }
  });
});

describe('POST /api/v1/invitations/:token/accept', () => {
  const RAW_TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd';

  async function postAction(
    app: ReturnType<typeof createApp>,
    authToken: string,
    action: 'accept' | 'reject',
    rawToken = RAW_TOKEN,
  ): Promise<Response> {
    return app.request(
      `https://api.finteam.test/api/v1/invitations/${encodeURIComponent(rawToken)}/${action}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      },
      testEnv,
    );
  }

  function acceptedRow() {
    return {
      Estado: 'ACEPTADA',
      Equipo: {
        Id: TEAM_ID,
        Nombre: 'Hogar Finanzas',
        Estado: 'ACTIVO',
        Rol: 'INTEGRANTE',
      },
    };
  }

  it('acepta la invitación con hash del token y devuelve el equipo activo', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      rpc: () => Promise.resolve(acceptedRow() as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await postAction(app, token, 'accept');
      const tokenHash = await hashInvitationToken(RAW_TOKEN);

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      const body = AcceptInvitationResponseSchema.parse(await response.json());
      expect(body).toEqual({
        status: 'ACEPTADA',
        team: {
          id: TEAM_ID,
          name: 'Hogar Finanzas',
          status: 'ACTIVO',
          role: 'INTEGRANTE',
        },
      });
      expect(calls.rpc).toEqual([
        {
          fn: 'aceptar_invitacion',
          args: { token_hash: tokenHash },
        },
      ]);
      expect(calls.select).toEqual([]);
      expect(JSON.stringify(body)).not.toContain(RAW_TOKEN);
      expect(JSON.stringify(body)).not.toContain(tokenHash);

      const metric = consoleInfo.mock.calls
        .map((call) => call[1] as Record<string, unknown> | undefined)
        .find((entry) => entry?.['event'] === 'http.request');
      expect(metric).toMatchObject({
        event: 'http.request',
        method: 'POST',
        endpoint: '/api/v1/invitations/:token/accept',
        status: 200,
      });
      const logs = JSON.stringify(consoleInfo.mock.calls);
      expect(logs).not.toContain(token);
      expect(logs).not.toContain(RAW_TOKEN);
      expect(logs).not.toContain(tokenHash);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('acepta con email_verified en user_metadata y rechaza un correo no verificado', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      rpc: () => Promise.resolve(acceptedRow() as never),
    });
    const app = createTestApp(data);
    const unverified = await signJwt(USER_ID, { email_verified: false });
    const fromMetadata = await signJwt(USER_ID, {
      email_verified: undefined,
      user_metadata: { email_verified: true },
    });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const rejected = await postAction(app, unverified, 'accept');
      expect(rejected.status).toBe(403);
      expect((await readProblem(rejected)).code).toBe('correo_no_verificado');
      expect(calls.rpc).toEqual([]);

      const accepted = await postAction(app, fromMetadata, 'accept');
      expect(accepted.status).toBe(200);
      expect(calls.rpc).toHaveLength(1);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('traduce correo_no_coincide a 403 con el correo esperado enmascarado', async () => {
    const data = createStubDataClient({
      rpc: () =>
        Promise.reject(new DataRequestError(400, 'correo_no_coincide', 'i***@example.com')),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await postAction(app, token, 'accept');

      expect(response.status).toBe(403);
      const body = await readProblem(response);
      expect(body.code).toBe('correo_no_coincide');
      expect(body.maskedEmail).toBe('i***@example.com');
      expect(body.instance).toBe('/api/v1/invitations/{token}');
      const logs = JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls]);
      expect(logs).not.toContain(token);
      expect(logs).not.toContain(RAW_TOKEN);
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  });

  it('no expone un detalle que no tenga formato de correo enmascarado', async () => {
    const data = createStubDataClient({
      rpc: () =>
        Promise.reject(new DataRequestError(400, 'correo_no_coincide', 'invitado@example.com')),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await postAction(app, token, 'accept');
      expect(response.status).toBe(403);
      const body = await readProblem(response);
      expect(body.code).toBe('correo_no_coincide');
      expect(body.maskedEmail).toBeUndefined();
      expect(JSON.stringify(body)).not.toContain('invitado@example.com');
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it.each([
    ['invitacion_expirada', 410, 'invitacion_expirada'],
    ['invitacion_cancelada', 410, 'invitacion_cancelada'],
    ['invitacion_aceptada', 410, 'invitacion_aceptada'],
    ['invitacion_rechazada', 410, 'invitacion_rechazada'],
    ['equipo_cerrado', 409, 'equipo_cerrado'],
    ['limite_integrantes', 409, 'limite_integrantes'],
    ['equipo_no_encontrado', 404, 'equipo_no_encontrado'],
  ])('traduce %s a %i problem+json con el código de dominio', async (reason, status, code) => {
    const data = createStubDataClient({
      rpc: () => Promise.reject(new DataRequestError(400, reason)),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await postAction(app, token, 'accept');

      expect(response.status).toBe(status);
      const body = await readProblem(response);
      expect(body.status).toBe(status);
      expect(body.code).toBe(code);
      expect(body.instance).toBe('/api/v1/invitations/{token}');
      expect(JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls])).not.toContain(
        token,
      );
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  });

  it('responde 404 para token inválido sin llamar a datos y sin filtrar el token', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({ calls });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      for (const invalidToken of ['corto', 'token$invalido', 'a'.repeat(257)]) {
        for (const action of ['accept', 'reject'] as const) {
          const response = await postAction(app, token, action, invalidToken);
          expect(response.status).toBe(404);
          const body = await readProblem(response);
          expect(body.code).toBe('invitacion_no_encontrada');
          expect(body.instance).toBe('/api/v1/invitations/{token}');
          expect(JSON.stringify(body)).not.toContain(invalidToken);
        }
      }
      expect(calls.rpc).toEqual([]);
      expect(calls.select).toEqual([]);
      const logs = JSON.stringify(consoleInfo.mock.calls);
      expect(logs).not.toContain('token$invalido');
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 401 sin token antes de crear el cliente de datos', async () => {
    const factory = vi.fn(() => createStubDataClient());
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(jwksResponse()));
    const app = createApp({ fetchFn, now: () => NOW_MS, createDataClient: factory });

    for (const action of ['accept', 'reject'] as const) {
      const response = await app.request(
        `https://api.finteam.test/api/v1/invitations/${RAW_TOKEN}/${action}`,
        { method: 'POST' },
        testEnv,
      );
      expect(response.status).toBe(401);
      expect((await readProblem(response)).code).toBe('token_ausente');
    }
    expect(factory).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/invitations/:token/reject', () => {
  const RAW_TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd';

  async function postReject(
    app: ReturnType<typeof createApp>,
    authToken: string,
  ): Promise<Response> {
    return app.request(
      `https://api.finteam.test/api/v1/invitations/${encodeURIComponent(RAW_TOKEN)}/reject`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      },
      testEnv,
    );
  }

  it('rechaza la invitación con hash del token y devuelve RECHAZADA sin crear membresía', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      rpc: () => Promise.resolve({ Estado: 'RECHAZADA' } as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await postReject(app, token);

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(RejectInvitationResponseSchema.parse(await response.json())).toEqual({
        status: 'RECHAZADA',
      });
      expect(calls.rpc).toEqual([
        {
          fn: 'rechazar_invitacion',
          args: { token_hash: await hashInvitationToken(RAW_TOKEN) },
        },
      ]);
      expect(calls.select).toEqual([]);
      const metric = consoleInfo.mock.calls
        .map((call) => call[1] as Record<string, unknown> | undefined)
        .find((entry) => entry?.['event'] === 'http.request');
      expect(metric).toMatchObject({
        event: 'http.request',
        method: 'POST',
        endpoint: '/api/v1/invitations/:token/reject',
        status: 200,
      });
      const logs = JSON.stringify(consoleInfo.mock.calls);
      expect(logs).not.toContain(token);
      expect(logs).not.toContain(RAW_TOKEN);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it.each([
    ['invitacion_expirada', 410, 'invitacion_expirada'],
    ['invitacion_cancelada', 410, 'invitacion_cancelada'],
    ['invitacion_aceptada', 410, 'invitacion_aceptada'],
    ['equipo_cerrado', 409, 'equipo_cerrado'],
    ['equipo_no_encontrado', 404, 'equipo_no_encontrado'],
  ])('traduce %s a %i problem+json con el código de dominio', async (reason, status, code) => {
    const data = createStubDataClient({
      rpc: () => Promise.reject(new DataRequestError(400, reason)),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await postReject(app, token);

      expect(response.status).toBe(status);
      const body = await readProblem(response);
      expect(body.code).toBe(code);
      expect(body.instance).toBe('/api/v1/invitations/{token}');
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  });

  it('traduce correo_no_coincide a 403 con el correo esperado enmascarado', async () => {
    const data = createStubDataClient({
      rpc: () =>
        Promise.reject(new DataRequestError(400, 'correo_no_coincide', 'i***@example.com')),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await postReject(app, token);
      expect(response.status).toBe(403);
      const body = await readProblem(response);
      expect(body.code).toBe('correo_no_coincide');
      expect(body.maskedEmail).toBe('i***@example.com');
    } finally {
      consoleInfo.mockRestore();
    }
  });
});
