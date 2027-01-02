import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ProblemDetailsSchema,
  TeamListResponseSchema,
  TeamMemberListResponseSchema,
  TeamResponseSchema,
  UpdateMemberRoleResponseSchema,
  type ProblemDetails,
} from '@finteam/contracts';
import { createApp, type ApiBindings } from '../src/app';
import { DataRequestError, type DataClient, type SelectQuery } from '../src/data';

const allowedOrigin = 'https://finteam-shell-dev.pages.dev';
const supabaseUrl = 'https://finteam-test.supabase.co';
const issuer = `${supabaseUrl}/auth/v1`;
const anonKey = 'sb_publishable_test';
const NOW_MS = Date.UTC(2026, 11, 27, 12, 0, 0);
const USER_ID = '11111111-1111-4111-8111-111111111111';
const TEAM_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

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

function createCreatedTeamRow() {
  return {
    Id: TEAM_ID,
    Nombre: 'Hogar',
    Estado: 'ACTIVO',
    FechaCreacion: '2026-12-27T12:00:00.000Z',
    FechaActualizacion: '2026-12-27T12:00:00.000Z',
  };
}

function createMembershipRows() {
  return [
    {
      Rol: 'ADMIN',
      Estado: 'ACTIVO',
      Equipos: { Id: TEAM_ID, Nombre: 'Hogar', Estado: 'ACTIVO' },
    },
  ];
}

async function readProblem(response: Response): Promise<ProblemDetails> {
  expect(response.headers.get('content-type')).toContain('application/problem+json');
  return ProblemDetailsSchema.parse(await response.json());
}

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  keyPair = {
    kid: 'key-teams',
    privateKey: pair.privateKey,
    publicJwk: { ...jwk, kid: 'key-teams', alg: 'ES256', use: 'sig' },
  };
});

describe('POST /api/v1/teams', () => {
  it('crea un equipo con nombre recortado y responde 201 con el contrato TeamResponse', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    let lastSchema: unknown;
    const data = createStubDataClient({
      calls,
      rpc: (_fn, _args, schema) => {
        lastSchema = schema;
        return Promise.resolve(createCreatedTeamRow() as never);
      },
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        'https://api.finteam.test/api/v1/teams',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ name: '  Hogar  ' }),
        },
        testEnv,
      );

      expect(response.status).toBe(201);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const body = TeamResponseSchema.parse(await response.json());
      expect(body).toEqual({ id: TEAM_ID, name: 'Hogar', status: 'ACTIVO', role: 'ADMIN' });
      expect(JSON.stringify(body)).not.toContain(token);
      expect(calls.rpc).toEqual([{ fn: 'crear_equipo', args: { nombre: 'Hogar' } }]);
      expect(calls.select).toEqual([]);
      expect(lastSchema).toBeDefined();

      const metric = consoleInfo.mock.calls
        .map((call) => call[1] as Record<string, unknown> | undefined)
        .find((entry) => entry?.['event'] === 'http.request');
      expect(metric).toMatchObject({
        event: 'http.request',
        method: 'POST',
        endpoint: '/api/v1/teams',
        status: 201,
        requestId: response.headers.get('x-request-id'),
      });
      expect(typeof metric?.['durationMs']).toBe('number');
      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain(token);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 400 problem+json indicando el campo name si el nombre es invalido', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      rpc: () => Promise.reject(new Error('rpc no debe llamarse')),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      for (const name of ['', '  ab  ', 'a'.repeat(61)]) {
        const response = await app.request(
          'https://api.finteam.test/api/v1/teams',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ name }),
          },
          testEnv,
        );

        expect(response.status).toBe(400);
        const body = await readProblem(response);
        expect(body.title).toBe('Solicitud inválida');
        expect(body.requestId).toBe(response.headers.get('x-request-id'));
        expect(body.errors?.[0]?.path).toBe('name');
      }
      expect(calls.rpc).toEqual([]);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 400 si falta el campo name o el cuerpo no es JSON valido', async () => {
    const data = createStubDataClient();
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const missing = await app.request(
        'https://api.finteam.test/api/v1/teams',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        },
        testEnv,
      );
      expect(missing.status).toBe(400);
      const missingBody = await readProblem(missing);
      expect(missingBody.errors?.[0]?.path).toBe('name');

      const invalidJson = await app.request(
        'https://api.finteam.test/api/v1/teams',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: '{',
        },
        testEnv,
      );
      expect(invalidJson.status).toBe(400);
      const invalidJsonBody = await readProblem(invalidJson);
      expect(invalidJsonBody.requestId).toBe(invalidJson.headers.get('x-request-id'));
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  });

  it('responde 401 sin token antes de crear el cliente de datos', async () => {
    const factory = vi.fn(() => createStubDataClient());
    const fetchFn = vi.fn<typeof fetch>(() => Promise.resolve(jwksResponse()));
    const app = createApp({ fetchFn, now: () => NOW_MS, createDataClient: factory });

    const response = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Hogar' }),
      },
      testEnv,
    );

    expect(response.status).toBe(401);
    const body = await readProblem(response);
    expect(body.code).toBe('token_ausente');
    expect(factory).not.toHaveBeenCalled();
  });

  it('traduce limite_equipos a 409 problem+json con codigo de dominio', async () => {
    const data = createStubDataClient({
      rpc: () => Promise.reject(new DataRequestError(400, 'limite_equipos')),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        'https://api.finteam.test/api/v1/teams',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ name: 'Hogar' }),
        },
        testEnv,
      );

      expect(response.status).toBe(409);
      const body = await readProblem(response);
      expect(body.status).toBe(409);
      expect(body.code).toBe('limite_equipos');
      expect(body.requestId).toBe(response.headers.get('x-request-id'));
      expect(JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls])).not.toContain(
        token,
      );
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  });

  it('traduce nombre_invalido de la base a 400 indicando el campo name', async () => {
    const data = createStubDataClient({
      rpc: () => Promise.reject(new DataRequestError(400, 'nombre_invalido')),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        'https://api.finteam.test/api/v1/teams',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ name: 'Hogar' }),
        },
        testEnv,
      );

      expect(response.status).toBe(400);
      const body = await readProblem(response);
      expect(body.code).toBe('nombre_invalido');
      expect(body.errors?.[0]?.path).toBe('name');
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
      const response = await app.request(
        'https://api.finteam.test/api/v1/teams',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ name: 'Hogar' }),
        },
        testEnv,
      );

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

describe('GET /api/v1/me/teams', () => {
  it('devuelve solo los equipos activos donde el usuario es integrante activo, con su rol', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      select: () =>
        Promise.resolve([
          ...createMembershipRows(),
          {
            Rol: 'INTEGRANTE',
            Estado: 'ACTIVO',
            Equipos: {
              Id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
              Nombre: 'Pareja',
              Estado: 'ACTIVO',
            },
          },
        ] as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        'https://api.finteam.test/api/v1/me/teams',
        { headers: { Authorization: `Bearer ${token}` } },
        testEnv,
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(TeamListResponseSchema.parse(await response.json())).toEqual([
        { id: TEAM_ID, name: 'Hogar', status: 'ACTIVO', role: 'ADMIN' },
        {
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          name: 'Pareja',
          status: 'ACTIVO',
          role: 'INTEGRANTE',
        },
      ]);
      expect(calls.select).toEqual([
        {
          table: 'IntegrantesEquipo',
          query: {
            columns: 'Rol,Estado,Equipos!inner(Id,Nombre,Estado)',
            filters: {
              UsuarioId: `eq.${USER_ID}`,
              Estado: 'eq.ACTIVO',
              'Equipos.Estado': 'eq.ACTIVO',
            },
          },
        },
      ]);
      expect(calls.rpc).toEqual([]);

      const metric = consoleInfo.mock.calls
        .map((call) => call[1] as Record<string, unknown> | undefined)
        .find((entry) => entry?.['event'] === 'http.request');
      expect(metric).toMatchObject({
        event: 'http.request',
        method: 'GET',
        endpoint: '/api/v1/me/teams',
        status: 200,
        requestId: response.headers.get('x-request-id'),
      });
      expect(typeof metric?.['durationMs']).toBe('number');
      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain(token);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 401 sin token', async () => {
    const app = createTestApp(createStubDataClient());
    const response = await app.request('https://api.finteam.test/api/v1/me/teams', {}, testEnv);

    expect(response.status).toBe(401);
    const body = await readProblem(response);
    expect(body.code).toBe('token_ausente');
  });

  it('filtra del resultado cualquier equipo que no este ACTIVO', async () => {
    const data = createStubDataClient({
      select: () =>
        Promise.resolve([
          {
            Rol: 'ADMIN',
            Estado: 'ACTIVO',
            Equipos: { Id: TEAM_ID, Nombre: 'Hogar', Estado: 'CERRADO' },
          },
        ] as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        'https://api.finteam.test/api/v1/me/teams',
        { headers: { Authorization: `Bearer ${token}` } },
        testEnv,
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual([]);
    } finally {
      consoleInfo.mockRestore();
    }
  });
});

describe('GET /api/v1/teams/:id/members', () => {
  const memberRows = [
    {
      Rol: 'INTEGRANTE',
      FechaIngreso: '2026-12-27T11:00:00+00:00',
      Usuarios: {
        Id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        Nombre: 'Beto Integrante',
        Email: 'beto@example.com',
        Avatar: null,
      },
    },
    {
      Rol: 'ADMIN',
      FechaIngreso: '2026-12-27T12:00:00+00:00',
      Usuarios: {
        Id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        Nombre: 'Carla Admin',
        Email: 'carla@example.com',
        Avatar: 'https://example.com/carla.png',
      },
    },
    {
      Rol: 'ADMIN',
      FechaIngreso: '2026-12-27T10:00:00+00:00',
      Usuarios: {
        Id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        Nombre: 'Ana Admin',
        Email: 'ana@example.com',
        Avatar: 'https://example.com/ana.png',
      },
    },
  ];

  it('devuelve integrantes activos con administradores primero y registra la metrica CPU', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    let lastSchema: unknown;
    const data = createStubDataClient({
      calls,
      select: (_table, _query, schema) => {
        lastSchema = schema;
        return Promise.resolve(memberRows as never);
      },
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members`,
        { headers: { Authorization: `Bearer ${token}` } },
        testEnv,
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(TeamMemberListResponseSchema.parse(await response.json())).toEqual([
        {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          name: 'Ana Admin',
          email: 'ana@example.com',
          avatar: 'https://example.com/ana.png',
          role: 'ADMIN',
          joinedAt: '2026-12-27T10:00:00.000Z',
        },
        {
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          name: 'Carla Admin',
          email: 'carla@example.com',
          avatar: 'https://example.com/carla.png',
          role: 'ADMIN',
          joinedAt: '2026-12-27T12:00:00.000Z',
        },
        {
          id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          name: 'Beto Integrante',
          email: 'beto@example.com',
          avatar: null,
          role: 'INTEGRANTE',
          joinedAt: '2026-12-27T11:00:00.000Z',
        },
      ]);
      expect(calls.select).toEqual([
        {
          table: 'IntegrantesEquipo',
          query: {
            columns: 'Rol,FechaIngreso,Usuarios!inner(Id,Nombre,Email,Avatar)',
            filters: {
              EquipoId: `eq.${TEAM_ID}`,
              Estado: 'eq.ACTIVO',
            },
          },
        },
      ]);
      expect(calls.rpc).toEqual([]);
      expect(lastSchema).toBeDefined();

      const metrics = consoleInfo.mock.calls
        .map((call) => call[1] as Record<string, unknown> | undefined)
        .filter((entry) => entry?.['event'] === 'http.request');
      expect(metrics).toHaveLength(1);
      expect(metrics[0]).toMatchObject({
        event: 'http.request',
        method: 'GET',
        endpoint: '/api/v1/teams/:id/members',
        status: 200,
        requestId: response.headers.get('x-request-id'),
      });
      expect(typeof metrics[0]?.['durationMs']).toBe('number');
      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain(token);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 404 sin revelar si el equipo existe cuando RLS no devuelve integrantes', async () => {
    const data = createStubDataClient({
      select: () => Promise.resolve([] as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members`,
        { headers: { Authorization: `Bearer ${token}` } },
        testEnv,
      );

      expect(response.status).toBe(404);
      const body = await readProblem(response);
      expect(body.status).toBe(404);
      expect(body.code).toBe('equipo_no_encontrado');
      expect(body.requestId).toBe(response.headers.get('x-request-id'));
      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain(token);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 400 si el id del equipo no es un UUID valido sin consultar datos', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({ calls });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        'https://api.finteam.test/api/v1/teams/no-es-uuid/members',
        { headers: { Authorization: `Bearer ${token}` } },
        testEnv,
      );

      expect(response.status).toBe(400);
      const body = await readProblem(response);
      expect(body.title).toBe('Solicitud inválida');
      expect(body.errors?.[0]?.path).toBe('id');
      expect(calls.select).toEqual([]);
      expect(calls.rpc).toEqual([]);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 401 sin token antes de crear el cliente de datos', async () => {
    const factory = vi.fn(() => createStubDataClient());
    const app = createApp({ now: () => NOW_MS, createDataClient: factory });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members`,
        {},
        testEnv,
      );

      expect(response.status).toBe(401);
      const body = await readProblem(response);
      expect(body.code).toBe('token_ausente');
      expect(factory).not.toHaveBeenCalled();
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('respeta el limite de subrequests y no registra el JWT si falla el acceso a datos', async () => {
    const data = createStubDataClient({
      select: () => Promise.reject(new DataRequestError(503)),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members`,
        { headers: { Authorization: `Bearer ${token}` } },
        testEnv,
      );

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

describe('PATCH /api/v1/teams/:id/members/:userId', () => {
  const MEMBER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  function updatedMemberRow(role: 'ADMIN' | 'INTEGRANTE') {
    return {
      Id: MEMBER_ID,
      Nombre: 'Beto Integrante',
      Email: 'beto@example.com',
      Avatar: null,
      Rol: role,
      FechaIngreso: '2026-12-27T11:00:00+00:00',
    };
  }

  function patchRequest(token: string, body: unknown): RequestInit {
    return {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    };
  }

  it('cambia el rol de un integrante y registra la metrica CPU sin filtrar el token', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      rpc: () => Promise.resolve(updatedMemberRow('ADMIN') as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/${MEMBER_ID}`,
        patchRequest(token, { role: 'ADMIN' }),
        testEnv,
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const body = UpdateMemberRoleResponseSchema.parse(await response.json());
      expect(body).toEqual({
        id: MEMBER_ID,
        name: 'Beto Integrante',
        email: 'beto@example.com',
        avatar: null,
        role: 'ADMIN',
        joinedAt: '2026-12-27T11:00:00.000Z',
      });
      expect(JSON.stringify(body)).not.toContain(token);
      expect(calls.rpc).toEqual([
        {
          fn: 'cambiar_rol',
          args: { equipo: TEAM_ID, usuario: MEMBER_ID, rol: 'ADMIN' },
        },
      ]);
      expect(calls.select).toEqual([]);

      const metrics = consoleInfo.mock.calls
        .map((call) => call[1] as Record<string, unknown> | undefined)
        .filter((entry) => entry?.['event'] === 'http.request');
      expect(metrics).toHaveLength(1);
      expect(metrics[0]).toMatchObject({
        event: 'http.request',
        method: 'PATCH',
        endpoint: '/api/v1/teams/:id/members/:userId',
        status: 200,
        requestId: response.headers.get('x-request-id'),
      });
      expect(typeof metrics[0]?.['durationMs']).toBe('number');
      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain(token);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('permite que un administrador cambie su propio rol', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      rpc: () => Promise.resolve(updatedMemberRow('INTEGRANTE') as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/${USER_ID}`,
        patchRequest(token, { role: 'INTEGRANTE' }),
        testEnv,
      );

      expect(response.status).toBe(200);
      const body = UpdateMemberRoleResponseSchema.parse(await response.json());
      expect(body.role).toBe('INTEGRANTE');
      expect(calls.rpc).toEqual([
        {
          fn: 'cambiar_rol',
          args: { equipo: TEAM_ID, usuario: USER_ID, rol: 'INTEGRANTE' },
        },
      ]);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 400 si el rol o el identificador del integrante son invalidos sin consultar datos', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({ calls });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const invalidRole = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/${MEMBER_ID}`,
        patchRequest(token, { role: 'SUPERADMIN' }),
        testEnv,
      );
      expect(invalidRole.status).toBe(400);
      const invalidRoleBody = await readProblem(invalidRole);
      expect(invalidRoleBody.errors?.[0]?.path).toBe('role');

      const invalidUser = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/no-es-uuid`,
        patchRequest(token, { role: 'ADMIN' }),
        testEnv,
      );
      expect(invalidUser.status).toBe(400);
      const invalidUserBody = await readProblem(invalidUser);
      expect(invalidUserBody.errors?.[0]?.path).toBe('userId');

      const extraField = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/${MEMBER_ID}`,
        patchRequest(token, { role: 'ADMIN', extra: true }),
        testEnv,
      );
      expect(extraField.status).toBe(400);

      expect(calls.rpc).toEqual([]);
      expect(calls.select).toEqual([]);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('traduce los errores de dominio de cambiar_rol a problem+json', async () => {
    const cases = [
      {
        reason: 'rol_invalido',
        status: 400,
        code: 'rol_invalido',
        detail: 'El rol debe ser ADMIN o INTEGRANTE.',
      },
      {
        reason: 'no_autorizado',
        status: 403,
        code: 'no_autorizado',
        detail: 'Solo un administrador del equipo puede realizar esta acci\u00f3n.',
      },
      {
        reason: 'equipo_no_encontrado',
        status: 404,
        code: 'equipo_no_encontrado',
        detail: 'El equipo no existe o no tienes acceso a \u00e9l.',
      },
      {
        reason: 'integrante_no_encontrado',
        status: 404,
        code: 'integrante_no_encontrado',
        detail: 'El integrante no existe o no pertenece al equipo.',
      },
      {
        reason: 'ultimo_administrador',
        status: 409,
        code: 'ultimo_administrador',
        detail: 'El equipo debe conservar al menos un administrador activo.',
      },
      {
        reason: 'equipo_cerrado',
        status: 409,
        code: 'equipo_cerrado',
        detail: 'El equipo est\u00e1 cerrado y no admite cambios.',
      },
    ] as const;

    const token = await signJwt();
    for (const entry of cases) {
      const data = createStubDataClient({
        rpc: () => Promise.reject(new DataRequestError(400, entry.reason)),
      });
      const app = createTestApp(data);
      const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
      try {
        const response = await app.request(
          `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/${MEMBER_ID}`,
          patchRequest(token, { role: 'INTEGRANTE' }),
          testEnv,
        );

        expect(response.status).toBe(entry.status);
        const body = await readProblem(response);
        expect(body.code).toBe(entry.code);
        expect(body.detail).toBe(entry.detail);
        expect(body.requestId).toBe(response.headers.get('x-request-id'));
        if (entry.code === 'rol_invalido') {
          expect(body.errors?.[0]?.path).toBe('role');
        }
      } finally {
        consoleInfo.mockRestore();
      }
    }
  });

  it('responde 401 sin token antes de crear el cliente de datos', async () => {
    const factory = vi.fn(() => createStubDataClient());
    const app = createApp({ now: () => NOW_MS, createDataClient: factory });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/${MEMBER_ID}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'ADMIN' }),
        },
        testEnv,
      );

      expect(response.status).toBe(401);
      const body = await readProblem(response);
      expect(body.code).toBe('token_ausente');
      expect(factory).not.toHaveBeenCalled();
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('mantiene 503 datos_no_disponibles ante fallos de datos y no registra el JWT', async () => {
    const data = createStubDataClient({
      rpc: () => Promise.reject(new DataRequestError(503)),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/${MEMBER_ID}`,
        patchRequest(token, { role: 'ADMIN' }),
        testEnv,
      );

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

describe('DELETE /api/v1/teams/:id/members/:userId', () => {
  const MEMBER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  function retiredMemberRow() {
    return {
      Id: MEMBER_ID,
      Estado: 'RETIRADO',
      FechaRetiro: '2026-12-27T12:00:00+00:00',
    };
  }

  function deleteRequest(token: string): RequestInit {
    return {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    };
  }

  it('retira a un integrante con 204 sin cuerpo y registra la metrica CPU sin filtrar el token', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      rpc: () => Promise.resolve(retiredMemberRow() as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/${MEMBER_ID}`,
        deleteRequest(token),
        testEnv,
      );

      expect(response.status).toBe(204);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.text()).toBe('');
      expect(calls.rpc).toEqual([
        {
          fn: 'retirar_integrante',
          args: { equipo: TEAM_ID, usuario: MEMBER_ID },
        },
      ]);
      expect(calls.select).toEqual([]);

      const metrics = consoleInfo.mock.calls
        .map((call) => call[1] as Record<string, unknown> | undefined)
        .filter((entry) => entry?.['event'] === 'http.request');
      expect(metrics).toHaveLength(1);
      expect(metrics[0]).toMatchObject({
        event: 'http.request',
        method: 'DELETE',
        endpoint: '/api/v1/teams/:id/members/:userId',
        status: 204,
        requestId: response.headers.get('x-request-id'),
      });
      expect(typeof metrics[0]?.['durationMs']).toBe('number');
      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain(token);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('abandona el equipo con el id propio usando abandonar_equipo y responde 204', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      rpc: () =>
        Promise.resolve({
          ...retiredMemberRow(),
          Id: USER_ID,
        } as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/${USER_ID}`,
        deleteRequest(token),
        testEnv,
      );

      expect(response.status).toBe(204);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.text()).toBe('');
      expect(calls.rpc).toEqual([
        {
          fn: 'abandonar_equipo',
          args: { equipo: TEAM_ID },
        },
      ]);
      expect(calls.select).toEqual([]);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('sugiere nombrar a otro administrador o cerrar el equipo al abandonar como último administrador', async () => {
    const data = createStubDataClient({
      rpc: () => Promise.reject(new DataRequestError(400, 'ultimo_administrador')),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/${USER_ID}`,
        deleteRequest(token),
        testEnv,
      );

      expect(response.status).toBe(409);
      const body = await readProblem(response);
      expect(body.code).toBe('ultimo_administrador');
      expect(body.detail).toBe(
        'No puedes abandonar el equipo siendo el último administrador. Debes nombrar a otro administrador o cerrar el equipo.',
      );
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 400 si el identificador del equipo o del integrante son invalidos sin consultar datos', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({ calls });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const invalidTeam = await app.request(
        `https://api.finteam.test/api/v1/teams/no-es-uuid/members/${MEMBER_ID}`,
        deleteRequest(token),
        testEnv,
      );
      expect(invalidTeam.status).toBe(400);
      const invalidTeamBody = await readProblem(invalidTeam);
      expect(invalidTeamBody.errors?.[0]?.path).toBe('id');

      const invalidUser = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/no-es-uuid`,
        deleteRequest(token),
        testEnv,
      );
      expect(invalidUser.status).toBe(400);
      const invalidUserBody = await readProblem(invalidUser);
      expect(invalidUserBody.errors?.[0]?.path).toBe('userId');

      expect(calls.rpc).toEqual([]);
      expect(calls.select).toEqual([]);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('traduce los errores de dominio de retirar_integrante a problem+json', async () => {
    const cases = [
      {
        reason: 'no_autorizado',
        status: 403,
        code: 'no_autorizado',
        detail: 'Solo un administrador del equipo puede realizar esta acción.',
      },
      {
        reason: 'equipo_no_encontrado',
        status: 404,
        code: 'equipo_no_encontrado',
        detail: 'El equipo no existe o no tienes acceso a él.',
      },
      {
        reason: 'integrante_no_encontrado',
        status: 404,
        code: 'integrante_no_encontrado',
        detail: 'El integrante no existe o no pertenece al equipo.',
      },
      {
        reason: 'ultimo_administrador',
        status: 409,
        code: 'ultimo_administrador',
        detail: 'El equipo debe conservar al menos un administrador activo.',
      },
      {
        reason: 'equipo_cerrado',
        status: 409,
        code: 'equipo_cerrado',
        detail: 'El equipo está cerrado y no admite cambios.',
      },
    ] as const;

    const token = await signJwt();
    for (const entry of cases) {
      const data = createStubDataClient({
        rpc: () => Promise.reject(new DataRequestError(400, entry.reason)),
      });
      const app = createTestApp(data);
      const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
      try {
        const response = await app.request(
          `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/${MEMBER_ID}`,
          deleteRequest(token),
          testEnv,
        );

        expect(response.status).toBe(entry.status);
        const body = await readProblem(response);
        expect(body.code).toBe(entry.code);
        expect(body.detail).toBe(entry.detail);
        expect(body.requestId).toBe(response.headers.get('x-request-id'));
      } finally {
        consoleInfo.mockRestore();
      }
    }
  });

  it('responde 401 sin token antes de crear el cliente de datos', async () => {
    const factory = vi.fn(() => createStubDataClient());
    const app = createApp({ now: () => NOW_MS, createDataClient: factory });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/${MEMBER_ID}`,
        { method: 'DELETE' },
        testEnv,
      );

      expect(response.status).toBe(401);
      const body = await readProblem(response);
      expect(body.code).toBe('token_ausente');
      expect(factory).not.toHaveBeenCalled();
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('mantiene 503 datos_no_disponibles ante fallos de datos y no registra el JWT', async () => {
    const data = createStubDataClient({
      rpc: () => Promise.reject(new DataRequestError(503)),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}/members/${MEMBER_ID}`,
        deleteRequest(token),
        testEnv,
      );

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

describe('PATCH /api/v1/teams/:id', () => {
  function updatedTeamRow(name: string, status: 'ACTIVO' | 'CERRADO' = 'ACTIVO') {
    return {
      Id: TEAM_ID,
      Nombre: name,
      Estado: status,
    };
  }

  function patchTeamRequest(token: string, body: unknown): RequestInit {
    return {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    };
  }

  it('renombra el equipo con nombre recortado y registra la métrica CPU sin filtrar el token', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      rpc: () => Promise.resolve(updatedTeamRow('Hogar Renombrado') as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}`,
        patchTeamRequest(token, { name: '  Hogar Renombrado  ' }),
        testEnv,
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const body = TeamResponseSchema.parse(await response.json());
      expect(body).toEqual({
        id: TEAM_ID,
        name: 'Hogar Renombrado',
        status: 'ACTIVO',
        role: 'ADMIN',
      });
      expect(JSON.stringify(body)).not.toContain(token);
      expect(calls.rpc).toEqual([
        {
          fn: 'renombrar_equipo',
          args: { equipo: TEAM_ID, nombre: 'Hogar Renombrado' },
        },
      ]);
      expect(calls.select).toEqual([]);

      const metrics = consoleInfo.mock.calls
        .map((call) => call[1] as Record<string, unknown> | undefined)
        .filter((entry) => entry?.['event'] === 'http.request');
      expect(metrics).toHaveLength(1);
      expect(metrics[0]).toMatchObject({
        event: 'http.request',
        method: 'PATCH',
        endpoint: '/api/v1/teams/:id',
        status: 200,
        requestId: response.headers.get('x-request-id'),
      });
      expect(typeof metrics[0]?.['durationMs']).toBe('number');
      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain(token);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('cierra el equipo con status CERRADO y el nombre como confirmación', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({
      calls,
      rpc: () => Promise.resolve(updatedTeamRow('Hogar', 'CERRADO') as never),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}`,
        patchTeamRequest(token, { status: 'CERRADO', name: '  Hogar  ' }),
        testEnv,
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const body = TeamResponseSchema.parse(await response.json());
      expect(body).toEqual({
        id: TEAM_ID,
        name: 'Hogar',
        status: 'CERRADO',
        role: 'ADMIN',
      });
      expect(calls.rpc).toEqual([
        {
          fn: 'cerrar_equipo',
          args: { equipo: TEAM_ID, confirmacion: 'Hogar' },
        },
      ]);
      expect(calls.select).toEqual([]);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('responde 400 con la ruta del campo inválido sin consultar datos', async () => {
    const calls: StubCalls = { rpc: [], select: [] };
    const data = createStubDataClient({ calls });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      for (const name of ['', '  ab  ', 'a'.repeat(61)]) {
        const response = await app.request(
          `https://api.finteam.test/api/v1/teams/${TEAM_ID}`,
          patchTeamRequest(token, { name }),
          testEnv,
        );

        expect(response.status).toBe(400);
        const body = await readProblem(response);
        expect(body.errors?.[0]?.path).toBe('name');
      }

      const invalidStatus = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}`,
        patchTeamRequest(token, { name: 'Hogar', status: 'ACTIVO' }),
        testEnv,
      );
      expect(invalidStatus.status).toBe(400);
      expect((await readProblem(invalidStatus)).errors?.[0]?.path).toBe('status');

      const missingName = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}`,
        patchTeamRequest(token, { status: 'CERRADO' }),
        testEnv,
      );
      expect(missingName.status).toBe(400);

      const extraField = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}`,
        patchTeamRequest(token, { name: 'Hogar', extra: true }),
        testEnv,
      );
      expect(extraField.status).toBe(400);

      const invalidId = await app.request(
        'https://api.finteam.test/api/v1/teams/no-es-uuid',
        patchTeamRequest(token, { name: 'Hogar' }),
        testEnv,
      );
      expect(invalidId.status).toBe(400);
      expect((await readProblem(invalidId)).errors?.[0]?.path).toBe('id');

      expect(calls.rpc).toEqual([]);
      expect(calls.select).toEqual([]);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('traduce los errores de dominio de renombrar y cerrar a problem+json', async () => {
    const cases = [
      {
        request: { name: 'Otro Nombre' },
        reason: 'nombre_invalido',
        status: 400,
        code: 'nombre_invalido',
        detail: 'El nombre del equipo debe tener entre 3 y 60 caracteres.',
        errorPath: 'name',
      },
      {
        request: { status: 'CERRADO', name: 'Otro Nombre' },
        reason: 'confirmacion_invalida',
        status: 400,
        code: 'confirmacion_invalida',
        detail: 'Escribe el nombre exacto del equipo para confirmar el cierre.',
        errorPath: 'name',
      },
      {
        request: { name: 'Otro Nombre' },
        reason: 'no_autorizado',
        status: 403,
        code: 'no_autorizado',
        detail: 'Solo un administrador del equipo puede realizar esta acción.',
      },
      {
        request: { name: 'Otro Nombre' },
        reason: 'equipo_no_encontrado',
        status: 404,
        code: 'equipo_no_encontrado',
        detail: 'El equipo no existe o no tienes acceso a él.',
      },
      {
        request: { name: 'Otro Nombre' },
        reason: 'equipo_cerrado',
        status: 409,
        code: 'equipo_cerrado',
        detail: 'El equipo está cerrado y no admite cambios.',
      },
    ] as const;

    const token = await signJwt();
    for (const entry of cases) {
      const body = entry.request;
      const data = createStubDataClient({
        rpc: () => Promise.reject(new DataRequestError(400, entry.reason)),
      });
      const app = createTestApp(data);
      const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
      try {
        const response = await app.request(
          `https://api.finteam.test/api/v1/teams/${TEAM_ID}`,
          patchTeamRequest(token, body),
          testEnv,
        );

        expect(response.status).toBe(entry.status);
        const problem = await readProblem(response);
        expect(problem.code).toBe(entry.code);
        expect(problem.detail).toBe(entry.detail);
        expect(problem.requestId).toBe(response.headers.get('x-request-id'));
        if ('errorPath' in entry) {
          expect(problem.errors?.[0]?.path).toBe(entry.errorPath);
        }
      } finally {
        consoleInfo.mockRestore();
      }
    }
  });

  it('responde 401 sin token antes de crear el cliente de datos', async () => {
    const factory = vi.fn(() => createStubDataClient());
    const app = createApp({ now: () => NOW_MS, createDataClient: factory });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Hogar' }),
        },
        testEnv,
      );

      expect(response.status).toBe(401);
      const body = await readProblem(response);
      expect(body.code).toBe('token_ausente');
      expect(factory).not.toHaveBeenCalled();
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('mantiene 503 datos_no_disponibles ante fallos de datos y no registra el JWT', async () => {
    const data = createStubDataClient({
      rpc: () => Promise.reject(new DataRequestError(503)),
    });
    const app = createTestApp(data);
    const token = await signJwt();
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${TEAM_ID}`,
        patchTeamRequest(token, { name: 'Hogar' }),
        testEnv,
      );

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
