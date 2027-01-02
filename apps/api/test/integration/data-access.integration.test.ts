import { afterAll, describe, expect, it, vi, type Mock } from 'vitest';
import { z } from 'zod';
import {
  AcceptInvitationResponseSchema,
  CreateInvitationResponseSchema,
  InvitationSchema,
  MeResponseSchema,
  ProblemDetailsSchema,
  PublicInvitationSchema,
  RejectInvitationResponseSchema,
  TeamInvitationListResponseSchema,
  TeamListResponseSchema,
  TeamMemberListResponseSchema,
  TeamResponseSchema,
} from '@finteam/contracts';
import { createApp, type ApiBindings } from '../../src/app';
import { createUserDataClient } from '../../src/data';
import { hashInvitationToken } from '../../src/invitations/token';

/**
 * Pruebas de integración contra el Supabase local (`pnpm db:start`).
 * Usan el servicio Auth real (JWT ES256 + JWKS) y PostgREST con RLS.
 * Si Supabase local no está levantado se omiten, salvo que
 * SUPABASE_INTEGRATION_REQUIRED=1 (CI).
 */
// `process` no está tipado en el entorno WebWorker de la API; aquí corre en Node.
const env =
  (
    globalThis as unknown as {
      readonly process?: { readonly env?: Readonly<Record<string, string | undefined>> };
    }
  ).process?.env ?? {};

const supabaseUrl = (env['SUPABASE_URL'] ?? 'http://127.0.0.1:54321').trim().replace(/\/+$/, '');
// Claves locales deterministas de Supabase CLI; solo son válidas en 127.0.0.1.
const anonKey =
  env['SUPABASE_ANON_KEY'] ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const serviceRoleKey =
  env['SUPABASE_SERVICE_ROLE_KEY'] ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const integrationRequired = env['SUPABASE_INTEGRATION_REQUIRED'] === '1';

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.toString();
  }
  return input.url;
}

const AdminUserResponseSchema = z.object({ id: z.string().min(1) });
const GenerateLinkResponseSchema = z.object({ hashed_token: z.string().min(1) });
const SessionResponseSchema = z.object({ access_token: z.string().min(1) });

async function isSupabaseLocalAvailable(): Promise<boolean> {
  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/health`);
    return response.ok;
  } catch {
    return false;
  }
}

const available = await isSupabaseLocalAvailable();
if (!available && integrationRequired) {
  throw new Error(
    `Supabase local no disponible en ${supabaseUrl}; ejecuta "pnpm db:start" antes de las pruebas de integración.`,
  );
}

const apiEnv: ApiBindings = {
  APP_ENV: 'local',
  APP_VERSION: '0.1.0',
  ALLOWED_ORIGINS: 'http://localhost:4200',
  SUPABASE_URL: supabaseUrl,
  SUPABASE_ANON_KEY: anonKey,
};

interface TestUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly avatar: string;
}

interface CreatedUsers {
  readonly users: TestUser[];
}

const created: CreatedUsers = { users: [] };

function adminHeaders(): Record<string, string> {
  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
  };
}

async function createTestUser(label: string): Promise<TestUser> {
  const suffix = crypto.randomUUID().slice(0, 8);
  const email = `integracion-${label}-${suffix}@example.com`;
  const name = `Usuario Integración ${label}`;
  const avatar = `https://example.com/avatar-${label}.png`;

  const response = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({
      email,
      email_confirm: true,
      user_metadata: { full_name: name, avatar_url: avatar },
    }),
  });
  expect(response.status).toBe(200);
  const body = AdminUserResponseSchema.parse(await response.json());
  const user = { id: body.id, email, name, avatar };
  created.users.push(user);
  return user;
}

async function signInTestUser(email: string): Promise<string> {
  const linkResponse = await fetch(`${supabaseUrl}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ type: 'magiclink', email }),
  });
  expect(linkResponse.status).toBe(200);
  const link = GenerateLinkResponseSchema.parse(await linkResponse.json());

  const verifyResponse = await fetch(`${supabaseUrl}/auth/v1/verify`, {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'magiclink', token_hash: link.hashed_token }),
  });
  expect(verifyResponse.status).toBe(200);
  const session = SessionResponseSchema.parse(await verifyResponse.json());
  return session.access_token;
}

async function updateProfileAsAdmin(userId: string, name: string, avatar: string | null) {
  const response = await fetch(
    `${supabaseUrl}/rest/v1/Usuarios?Id=eq.${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      headers: { ...adminHeaders(), Prefer: 'return=minimal' },
      body: JSON.stringify({ Nombre: name, Avatar: avatar }),
    },
  );
  expect(response.status).toBe(204);
}

async function insertMembershipAsAdmin(
  equipoId: string,
  usuarioId: string,
  rol: 'ADMIN' | 'INTEGRANTE' = 'INTEGRANTE',
): Promise<void> {
  const response = await fetch(`${supabaseUrl}/rest/v1/IntegrantesEquipo`, {
    method: 'POST',
    headers: { ...adminHeaders(), Prefer: 'return=minimal' },
    body: JSON.stringify({ EquipoId: equipoId, UsuarioId: usuarioId, Rol: rol, Estado: 'ACTIVO' }),
  });
  expect(response.status).toBe(201);
}

async function updateTeamStatusAsAdmin(
  equipoId: string,
  estado: 'ACTIVO' | 'CERRADO',
): Promise<void> {
  const response = await fetch(
    `${supabaseUrl}/rest/v1/Equipos?Id=eq.${encodeURIComponent(equipoId)}`,
    {
      method: 'PATCH',
      headers: { ...adminHeaders(), Prefer: 'return=minimal' },
      body: JSON.stringify({ Estado: estado }),
    },
  );
  expect(response.status).toBe(204);
}

async function retireMembershipAsAdmin(equipoId: string, usuarioId: string): Promise<void> {
  const response = await fetch(
    `${supabaseUrl}/rest/v1/IntegrantesEquipo?EquipoId=eq.${encodeURIComponent(equipoId)}&UsuarioId=eq.${encodeURIComponent(usuarioId)}`,
    {
      method: 'PATCH',
      headers: { ...adminHeaders(), Prefer: 'return=minimal' },
      body: JSON.stringify({ Estado: 'RETIRADO', FechaRetiro: new Date().toISOString() }),
    },
  );
  expect(response.status).toBe(204);
}

async function deleteTestUsers(): Promise<void> {
  for (const user of created.users) {
    const response = await fetch(`${supabaseUrl}/auth/v1/admin/users/${user.id}`, {
      method: 'DELETE',
      headers: adminHeaders(),
    });
    await response.text();
  }
}

afterAll(async () => {
  if (available) {
    await deleteTestUsers();
  }
});

describe.skipIf(!available)('acceso a datos con el JWT del usuario contra Supabase local', () => {
  it('GET /me consulta Usuarios con el JWT del usuario (RLS) y no con los claims', async () => {
    const user = await createTestUser('perfil');
    const token = await signInTestUser(user.email);
    // Se cambia tras el login porque cualquier update en auth.users resincroniza
    // el perfil desde raw_user_meta_data (US-1.2).
    await updateProfileAsAdmin(user.id, 'Nombre desde la base', null);

    const fetchSpy: Mock<typeof fetch> = vi.fn<typeof fetch>((input, init) => fetch(input, init));
    const app = createApp({ fetchFn: fetchSpy });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await app.request(
        'https://api.finteam.test/api/v1/me',
        { headers: { Authorization: `Bearer ${token}` } },
        apiEnv,
      );

      expect(response.status).toBe(200);
      const body = MeResponseSchema.parse(await response.json());
      expect(body).toEqual({
        id: user.id,
        name: 'Nombre desde la base',
        email: user.email,
        avatar: null,
      });
      expect(JSON.stringify(body)).not.toContain(token);

      // JWKS (en frío) + una consulta PostgREST: como máximo 3 subrequests.
      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);

      const restCall = fetchSpy.mock.calls.find(([input]) =>
        requestUrl(input).includes('/rest/v1/Usuarios'),
      );
      expect(restCall).toBeDefined();
      const restHeaders = restCall?.[1]?.headers as Record<string, string>;
      expect(restHeaders['apikey']).toBe(anonKey);
      expect(restHeaders['Authorization']).toBe(`Bearer ${token}`);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('RLS aísla los perfiles: con el JWT de A no se lee el perfil de B', async () => {
    const userA = await createTestUser('a');
    const userB = await createTestUser('b');
    const tokenA = await signInTestUser(userA.email);
    const tokenB = await signInTestUser(userB.email);
    const dataA = createUserDataClient({ supabaseUrl, anonKey }, tokenA);
    const ProfileSchema = z.object({
      Id: z.uuid(),
      Nombre: z.string(),
      Email: z.string(),
    });

    const own = await dataA.select(
      'Usuarios',
      { columns: 'Id,Nombre,Email', filters: { Id: `eq.${userA.id}` } },
      ProfileSchema,
    );
    expect(own).toHaveLength(1);
    expect(own[0]?.Id).toBe(userA.id);

    const other = await dataA.select(
      'Usuarios',
      { columns: 'Id,Nombre,Email', filters: { Id: `eq.${userB.id}` } },
      ProfileSchema,
    );
    expect(other).toEqual([]);

    const dataB = createUserDataClient({ supabaseUrl, anonKey }, tokenB);
    const ownB = await dataB.select(
      'Usuarios',
      { columns: 'Id,Nombre,Email', filters: { Id: `eq.${userB.id}` } },
      ProfileSchema,
    );
    expect(ownB).toHaveLength(1);
    expect(ownB[0]?.Id).toBe(userB.id);
  });

  it('una consulta sin JWT válido a una tabla con RLS no devuelve datos', async () => {
    const responseWithoutToken = await fetch(`${supabaseUrl}/rest/v1/Usuarios?select=Id,Nombre`, {
      headers: { apikey: anonKey, Accept: 'application/json' },
    });
    if (responseWithoutToken.ok) {
      expect(await responseWithoutToken.json()).toEqual([]);
    } else {
      expect(responseWithoutToken.status).toBeGreaterThanOrEqual(400);
    }

    const responseWithInvalidToken = await fetch(`${supabaseUrl}/rest/v1/Usuarios?select=Id`, {
      headers: {
        apikey: anonKey,
        Authorization: 'Bearer token-invalido',
        Accept: 'application/json',
      },
    });
    if (responseWithInvalidToken.ok) {
      expect(await responseWithInvalidToken.json()).toEqual([]);
    } else {
      expect(responseWithInvalidToken.status).toBeGreaterThanOrEqual(400);
    }
  });

  it('GET /me sin token responde 401 antes de crear cualquier cliente de datos', async () => {
    const app = createApp();
    const response = await app.request('https://api.finteam.test/api/v1/me', {}, apiEnv);

    expect(response.status).toBe(401);
    const body = ProblemDetailsSchema.parse(await response.json());
    expect(body.code).toBe('token_ausente');
  });

  it('POST /api/v1/teams crea el equipo y la membresía ADMIN en una transacción con <= 3 subrequests', async () => {
    const user = await createTestUser('crear-equipo');
    const token = await signInTestUser(user.email);
    const fetchSpy: Mock<typeof fetch> = vi.fn<typeof fetch>((input, init) => fetch(input, init));
    const app = createApp({ fetchFn: fetchSpy });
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
          body: JSON.stringify({ name: '  Hogar  ' }),
        },
        apiEnv,
      );

      expect(response.status).toBe(201);
      const team = TeamResponseSchema.parse(await response.json());
      expect(team).toMatchObject({ name: 'Hogar', status: 'ACTIVO', role: 'ADMIN' });
      expect(JSON.stringify(team)).not.toContain(token);
      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);

      const rpcCall = fetchSpy.mock.calls.find(([input]) =>
        requestUrl(input).includes('/rest/v1/rpc/crear_equipo'),
      );
      expect(rpcCall).toBeDefined();
      expect(rpcCall?.[1]?.method).toBe('POST');
      const headers = rpcCall?.[1]?.headers as Record<string, string>;
      expect(headers['apikey']).toBe(anonKey);
      expect(headers['Authorization']).toBe(`Bearer ${token}`);

      const data = createUserDataClient({ supabaseUrl, anonKey }, token);
      const memberships = await data.select(
        'IntegrantesEquipo',
        {
          columns: 'EquipoId,UsuarioId,Rol,Estado',
          filters: { EquipoId: `eq.${team.id}`, UsuarioId: `eq.${user.id}` },
        },
        z.object({
          EquipoId: z.uuid(),
          UsuarioId: z.uuid(),
          Rol: z.string(),
          Estado: z.string(),
        }),
      );
      expect(memberships).toEqual([
        { EquipoId: team.id, UsuarioId: user.id, Rol: 'ADMIN', Estado: 'ACTIVO' },
      ]);
      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain(token);
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain(token);
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  });

  it('POST /api/v1/teams responde 400 indicando el campo name si el nombre no es válido', async () => {
    const user = await createTestUser('nombre-invalido');
    const token = await signInTestUser(user.email);
    const app = createApp();

    const response = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '  ab  ' }),
      },
      apiEnv,
    );

    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toContain('application/problem+json');
    const body = ProblemDetailsSchema.parse(await response.json());
    expect(body.requestId).toBe(response.headers.get('x-request-id'));
    expect(body.errors?.[0]?.path).toBe('name');
  });

  it('POST /api/v1/teams responde 409 limite_equipos al superar 5 equipos activos creados', async () => {
    const user = await createTestUser('limite-equipos');
    const token = await signInTestUser(user.email);
    const app = createApp();

    for (let index = 1; index <= 5; index += 1) {
      const response = await app.request(
        'https://api.finteam.test/api/v1/teams',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: `Equipo ${index}` }),
        },
        apiEnv,
      );
      expect(response.status).toBe(201);
      expect(TeamResponseSchema.parse(await response.json()).role).toBe('ADMIN');
    }

    const sixth = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Equipo 6' }),
      },
      apiEnv,
    );
    expect(sixth.status).toBe(409);
    const problem = ProblemDetailsSchema.parse(await sixth.json());
    expect(problem.code).toBe('limite_equipos');

    const list = await app.request(
      'https://api.finteam.test/api/v1/me/teams',
      { headers: { Authorization: `Bearer ${token}` } },
      apiEnv,
    );
    expect(list.status).toBe(200);
    expect(TeamListResponseSchema.parse(await list.json())).toHaveLength(5);
  }, 15_000);

  it('GET /api/v1/me/teams usa <= 3 subrequests, envía el JWT del usuario y no lo registra', async () => {
    const user = await createTestUser('listar-equipos');
    const token = await signInTestUser(user.email);
    const app = createApp();
    const created = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Equipo Lista' }),
      },
      apiEnv,
    );
    expect(created.status).toBe(201);

    const fetchSpy: Mock<typeof fetch> = vi.fn<typeof fetch>((input, init) => fetch(input, init));
    const listApp = createApp({ fetchFn: fetchSpy });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);

    try {
      const response = await listApp.request(
        'https://api.finteam.test/api/v1/me/teams',
        { headers: { Authorization: `Bearer ${token}` } },
        apiEnv,
      );

      expect(response.status).toBe(200);
      const teams = TeamListResponseSchema.parse(await response.json());
      expect(teams).toHaveLength(1);
      expect(teams[0]?.role).toBe('ADMIN');
      expect(JSON.stringify(teams)).not.toContain(token);
      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);

      const restCall = fetchSpy.mock.calls.find(([input]) =>
        requestUrl(input).includes('/rest/v1/IntegrantesEquipo'),
      );
      expect(restCall).toBeDefined();
      const headers = restCall?.[1]?.headers as Record<string, string>;
      expect(headers['apikey']).toBe(anonKey);
      expect(headers['Authorization']).toBe(`Bearer ${token}`);
      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain(token);
    } finally {
      consoleInfo.mockRestore();
    }
  });

  it('RLS aísla Equipos e IntegrantesEquipo entre usuarios y bloquea escrituras directas', async () => {
    const userA = await createTestUser('rls-equipos-a');
    const userB = await createTestUser('rls-equipos-b');
    const tokenA = await signInTestUser(userA.email);
    const tokenB = await signInTestUser(userB.email);
    const app = createApp();

    const createdA = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Equipo A' }),
      },
      apiEnv,
    );
    expect(createdA.status).toBe(201);
    const teamA = TeamResponseSchema.parse(await createdA.json());

    const createdB = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenB}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Equipo B' }),
      },
      apiEnv,
    );
    expect(createdB.status).toBe(201);
    const teamB = TeamResponseSchema.parse(await createdB.json());

    const dataA = createUserDataClient({ supabaseUrl, anonKey }, tokenA);
    const TeamRowSchema = z.object({ Id: z.uuid(), Nombre: z.string() });
    const MembershipRowSchema = z.object({
      EquipoId: z.uuid(),
      UsuarioId: z.uuid(),
      Rol: z.string(),
      Estado: z.string(),
    });

    const teamsSeenByA = await dataA.select('Equipos', { columns: 'Id,Nombre' }, TeamRowSchema);
    expect(teamsSeenByA).toEqual([{ Id: teamA.id, Nombre: 'Equipo A' }]);
    expect(teamsSeenByA.some((team) => team.Id === teamB.id)).toBe(false);

    const membershipsSeenByA = await dataA.select(
      'IntegrantesEquipo',
      { columns: 'EquipoId,UsuarioId,Rol,Estado', filters: { EquipoId: `eq.${teamB.id}` } },
      MembershipRowSchema,
    );
    expect(membershipsSeenByA).toEqual([]);

    const dataB = createUserDataClient({ supabaseUrl, anonKey }, tokenB);
    const teamsSeenByB = await dataB.select('Equipos', { columns: 'Id,Nombre' }, TeamRowSchema);
    expect(teamsSeenByB).toEqual([{ Id: teamB.id, Nombre: 'Equipo B' }]);

    const userHeaders = {
      apikey: anonKey,
      Authorization: `Bearer ${tokenA}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    };
    const directInsert = await fetch(`${supabaseUrl}/rest/v1/Equipos`, {
      method: 'POST',
      headers: userHeaders,
      body: JSON.stringify({ Nombre: 'Intruso', CreadoPor: userA.id }),
    });
    expect(directInsert.status).toBeGreaterThanOrEqual(400);

    const directUpdate = await fetch(
      `${supabaseUrl}/rest/v1/Equipos?Id=eq.${encodeURIComponent(teamB.id)}`,
      {
        method: 'PATCH',
        headers: userHeaders,
        body: JSON.stringify({ Nombre: 'Hackeado' }),
      },
    );
    expect(directUpdate.status).toBeGreaterThanOrEqual(400);

    const directDelete = await fetch(
      `${supabaseUrl}/rest/v1/Equipos?Id=eq.${encodeURIComponent(teamB.id)}`,
      { method: 'DELETE', headers: userHeaders },
    );
    expect(directDelete.status).toBeGreaterThanOrEqual(400);

    const teamBAfter = TeamResponseSchema.parse(
      await (
        await app.request(
          'https://api.finteam.test/api/v1/me/teams',
          { headers: { Authorization: `Bearer ${tokenB}` } },
          apiEnv,
        )
      )
        .json()
        .then((teams) => (teams as unknown[])[0]),
    );
    expect(teamBAfter).toMatchObject({ id: teamB.id, name: 'Equipo B' });
  });

  it('GET /me/teams devuelve el rol real, filtra cerrados/retirados y permite leer el perfil de compañeros', async () => {
    const userA = await createTestUser('companero-a');
    const userB = await createTestUser('companero-b');
    const outsider = await createTestUser('companero-c');
    const tokenA = await signInTestUser(userA.email);
    const tokenB = await signInTestUser(userB.email);
    const tokenC = await signInTestUser(outsider.email);
    const app = createApp();

    const created = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Equipo Compartido' }),
      },
      apiEnv,
    );
    expect(created.status).toBe(201);
    const team = TeamResponseSchema.parse(await created.json());

    await insertMembershipAsAdmin(team.id, userB.id, 'INTEGRANTE');

    const listB = await app.request(
      'https://api.finteam.test/api/v1/me/teams',
      { headers: { Authorization: `Bearer ${tokenB}` } },
      apiEnv,
    );
    expect(listB.status).toBe(200);
    expect(TeamListResponseSchema.parse(await listB.json())).toEqual([
      { id: team.id, name: 'Equipo Compartido', status: 'ACTIVO', role: 'INTEGRANTE' },
    ]);

    const listC = await app.request(
      'https://api.finteam.test/api/v1/me/teams',
      { headers: { Authorization: `Bearer ${tokenC}` } },
      apiEnv,
    );
    expect(TeamListResponseSchema.parse(await listC.json())).toEqual([]);

    const ProfileSchema = z.object({ Id: z.uuid(), Nombre: z.string(), Email: z.string() });
    const dataA = createUserDataClient({ supabaseUrl, anonKey }, tokenA);
    const dataB = createUserDataClient({ supabaseUrl, anonKey }, tokenB);
    const dataC = createUserDataClient({ supabaseUrl, anonKey }, tokenC);

    const profileBSeenByA = await dataA.select(
      'Usuarios',
      { columns: 'Id,Nombre,Email', filters: { Id: `eq.${userB.id}` } },
      ProfileSchema,
    );
    expect(profileBSeenByA).toHaveLength(1);
    expect(profileBSeenByA[0]?.Id).toBe(userB.id);

    const profileASeenByB = await dataB.select(
      'Usuarios',
      { columns: 'Id,Nombre,Email', filters: { Id: `eq.${userA.id}` } },
      ProfileSchema,
    );
    expect(profileASeenByB).toHaveLength(1);
    expect(profileASeenByB[0]?.Id).toBe(userA.id);

    const profileASeenByOutsider = await dataC.select(
      'Usuarios',
      { columns: 'Id,Nombre,Email', filters: { Id: `eq.${userA.id}` } },
      ProfileSchema,
    );
    expect(profileASeenByOutsider).toEqual([]);

    await retireMembershipAsAdmin(team.id, userB.id);
    const listBAfterRetire = await app.request(
      'https://api.finteam.test/api/v1/me/teams',
      { headers: { Authorization: `Bearer ${tokenB}` } },
      apiEnv,
    );
    expect(TeamListResponseSchema.parse(await listBAfterRetire.json())).toEqual([]);

    const profileASeenByRetiredB = await dataB.select(
      'Usuarios',
      { columns: 'Id,Nombre,Email', filters: { Id: `eq.${userA.id}` } },
      ProfileSchema,
    );
    expect(profileASeenByRetiredB).toEqual([]);

    await updateTeamStatusAsAdmin(team.id, 'CERRADO');
    const listAAfterClose = await app.request(
      'https://api.finteam.test/api/v1/me/teams',
      { headers: { Authorization: `Bearer ${tokenA}` } },
      apiEnv,
    );
    expect(TeamListResponseSchema.parse(await listAAfterClose.json())).toEqual([]);
  });

  it('GET /api/v1/teams/:id/members devuelve solo activos, administradores primero y 404 a ajenos con <= 3 subrequests', async () => {
    const admin = await createTestUser('miembros-admin');
    const member = await createTestUser('miembros-integrante');
    const retired = await createTestUser('miembros-retirado');
    const outsider = await createTestUser('miembros-ajeno');
    const tokenAdmin = await signInTestUser(admin.email);
    const tokenMember = await signInTestUser(member.email);
    const tokenRetired = await signInTestUser(retired.email);
    const tokenOutsider = await signInTestUser(outsider.email);
    const app = createApp();

    const created = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Equipo Integrantes' }),
      },
      apiEnv,
    );
    expect(created.status).toBe(201);
    const team = TeamResponseSchema.parse(await created.json());

    await insertMembershipAsAdmin(team.id, member.id, 'INTEGRANTE');
    await insertMembershipAsAdmin(team.id, retired.id, 'INTEGRANTE');
    await retireMembershipAsAdmin(team.id, retired.id);
    await updateProfileAsAdmin(member.id, member.name, null);

    const fetchSpy: Mock<typeof fetch> = vi.fn<typeof fetch>((input, init) => fetch(input, init));
    const membersApp = createApp({ fetchFn: fetchSpy });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await membersApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/members`,
        { headers: { Authorization: `Bearer ${tokenMember}` } },
        apiEnv,
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const body = TeamMemberListResponseSchema.parse(await response.json());
      expect(body).toHaveLength(2);
      expect(body.map((item) => item.role)).toEqual(['ADMIN', 'INTEGRANTE']);
      expect(body[0]).toMatchObject({
        id: admin.id,
        name: admin.name,
        email: admin.email,
        avatar: admin.avatar,
        role: 'ADMIN',
      });
      expect(body[1]).toMatchObject({
        id: member.id,
        name: member.name,
        email: member.email,
        avatar: null,
        role: 'INTEGRANTE',
      });
      expect(body.some((item) => item.id === retired.id)).toBe(false);
      expect(body.some((item) => item.id === outsider.id)).toBe(false);
      for (const item of body) {
        expect(new Date(item.joinedAt).toISOString()).toBe(item.joinedAt);
      }
      expect(JSON.stringify(body)).not.toContain(tokenMember);
      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);

      const restCall = fetchSpy.mock.calls.find(([input]) =>
        requestUrl(input).includes('/rest/v1/IntegrantesEquipo'),
      );
      expect(restCall).toBeDefined();
      const restHeaders = restCall?.[1]?.headers as Record<string, string>;
      expect(restHeaders['apikey']).toBe(anonKey);
      expect(restHeaders['Authorization']).toBe(`Bearer ${tokenMember}`);
      expect(requestUrl(restCall?.[0] ?? '')).toContain('Estado=eq.ACTIVO');

      fetchSpy.mockClear();
      const denied = await membersApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/members`,
        { headers: { Authorization: `Bearer ${tokenOutsider}` } },
        apiEnv,
      );
      expect(denied.status).toBe(404);
      expect(denied.headers.get('content-type')).toContain('application/problem+json');
      const deniedProblem = ProblemDetailsSchema.parse(await denied.json());
      expect(deniedProblem.code).toBe('equipo_no_encontrado');
      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);

      fetchSpy.mockClear();
      const retiredResponse = await membersApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/members`,
        { headers: { Authorization: `Bearer ${tokenRetired}` } },
        apiEnv,
      );
      expect(retiredResponse.status).toBe(404);
      expect(ProblemDetailsSchema.parse(await retiredResponse.json()).code).toBe(
        'equipo_no_encontrado',
      );
      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);

      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain(tokenMember);
      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain(tokenOutsider);
      expect(JSON.stringify(consoleInfo.mock.calls)).not.toContain(tokenRetired);
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain(tokenMember);
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  });

  it('DELETE /api/v1/teams/:id/members/:userId retira con 204, conserva historial, aplica RLS y protege al último administrador', async () => {
    const adminA = await createTestUser('retiro-admin-a');
    const adminB = await createTestUser('retiro-admin-b');
    const member = await createTestUser('retiro-integrante');
    const outsider = await createTestUser('retiro-ajeno');
    const tokenAdminA = await signInTestUser(adminA.email);
    const tokenAdminB = await signInTestUser(adminB.email);
    const tokenMember = await signInTestUser(member.email);
    const tokenOutsider = await signInTestUser(outsider.email);
    const app = createApp();

    const created = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenAdminA}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Equipo Retiros' }),
      },
      apiEnv,
    );
    expect(created.status).toBe(201);
    const team = TeamResponseSchema.parse(await created.json());
    await insertMembershipAsAdmin(team.id, adminB.id, 'ADMIN');
    await insertMembershipAsAdmin(team.id, member.id, 'INTEGRANTE');

    const fetchSpy: Mock<typeof fetch> = vi.fn<typeof fetch>((input, init) => fetch(input, init));
    const retiroApp = createApp({ fetchFn: fetchSpy });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const deleteWith = (userId: string, token: string) =>
        retiroApp.request(
          `https://api.finteam.test/api/v1/teams/${team.id}/members/${userId}`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          },
          apiEnv,
        );

      const memberAttempt = await deleteWith(adminA.id, tokenMember);
      expect(memberAttempt.status).toBe(403);
      expect(ProblemDetailsSchema.parse(await memberAttempt.json()).code).toBe('no_autorizado');

      const outsiderAttempt = await deleteWith(member.id, tokenOutsider);
      expect(outsiderAttempt.status).toBe(404);
      expect(ProblemDetailsSchema.parse(await outsiderAttempt.json()).code).toBe(
        'equipo_no_encontrado',
      );

      fetchSpy.mockClear();
      const removed = await deleteWith(member.id, tokenAdminA);
      expect(removed.status).toBe(204);
      expect(removed.headers.get('cache-control')).toBe('no-store');
      expect(await removed.text()).toBe('');
      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);
      const rpcCall = fetchSpy.mock.calls.find(([input]) =>
        requestUrl(input).includes('/rest/v1/rpc/retirar_integrante'),
      );
      expect(rpcCall).toBeDefined();
      const rpcHeaders = rpcCall?.[1]?.headers as Record<string, string>;
      expect(rpcHeaders['Authorization']).toBe(`Bearer ${tokenAdminA}`);
      expect(JSON.stringify(rpcCall?.[1]?.body ?? '')).not.toContain(tokenAdminA);

      const membershipRows = await fetch(
        `${supabaseUrl}/rest/v1/IntegrantesEquipo?EquipoId=eq.${encodeURIComponent(team.id)}&UsuarioId=eq.${encodeURIComponent(member.id)}&select=Id,Estado,Rol,FechaRetiro,FechaIngreso`,
        { headers: adminHeaders() },
      ).then(async (response) => {
        expect(response.status).toBe(200);
        return z
          .array(
            z.object({
              Id: z.uuid(),
              Estado: z.string(),
              Rol: z.string(),
              FechaRetiro: z.string().nullable(),
              FechaIngreso: z.string(),
            }),
          )
          .parse(await response.json());
      });
      expect(membershipRows).toHaveLength(1);
      expect(membershipRows[0]?.Estado).toBe('RETIRADO');
      expect(membershipRows[0]?.Rol).toBe('INTEGRANTE');
      expect(membershipRows[0]?.FechaRetiro).toBeTruthy();

      const totalMemberships = await fetch(
        `${supabaseUrl}/rest/v1/IntegrantesEquipo?EquipoId=eq.${encodeURIComponent(team.id)}&select=Id`,
        { headers: adminHeaders() },
      ).then(async (response) => {
        expect(response.status).toBe(200);
        return z.array(z.object({ Id: z.uuid() })).parse(await response.json());
      });
      expect(totalMemberships).toHaveLength(3);

      // RLS tras el retiro: la sesión abierta del retirado pierde el acceso de inmediato.
      const retiredMembers = await retiroApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/members`,
        { headers: { Authorization: `Bearer ${tokenMember}` } },
        apiEnv,
      );
      expect(retiredMembers.status).toBe(404);
      expect(ProblemDetailsSchema.parse(await retiredMembers.json()).code).toBe(
        'equipo_no_encontrado',
      );

      const retiredTeams = await retiroApp.request(
        'https://api.finteam.test/api/v1/me/teams',
        { headers: { Authorization: `Bearer ${tokenMember}` } },
        apiEnv,
      );
      expect(retiredTeams.status).toBe(200);
      expect(TeamListResponseSchema.parse(await retiredTeams.json())).toEqual([]);

      const retiredDelete = await deleteWith(adminA.id, tokenMember);
      expect(retiredDelete.status).toBe(404);
      expect(ProblemDetailsSchema.parse(await retiredDelete.json()).code).toBe(
        'equipo_no_encontrado',
      );

      const again = await deleteWith(member.id, tokenAdminA);
      expect(again.status).toBe(404);
      expect(ProblemDetailsSchema.parse(await again.json()).code).toBe('integrante_no_encontrado');

      const retireSecondAdmin = await deleteWith(adminB.id, tokenAdminA);
      expect(retireSecondAdmin.status).toBe(204);
      expect(await retireSecondAdmin.text()).toBe('');

      const lastAdmin = await deleteWith(adminA.id, tokenAdminA);
      expect(lastAdmin.status).toBe(409);
      const lastAdminBody = ProblemDetailsSchema.parse(await lastAdmin.json());
      expect(lastAdminBody.code).toBe('ultimo_administrador');
      expect(lastAdminBody.requestId).toBe(lastAdmin.headers.get('x-request-id'));

      const logs = JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls]);
      const metrics = consoleInfo.mock.calls
        .map((call) => call[1] as Record<string, unknown> | undefined)
        .filter((entry) => entry?.['event'] === 'http.request');
      expect(
        metrics.some(
          (entry) =>
            entry?.['method'] === 'DELETE' &&
            entry['endpoint'] === '/api/v1/teams/:id/members/:userId' &&
            entry['status'] === 204,
        ),
      ).toBe(true);
      for (const token of [tokenAdminA, tokenAdminB, tokenMember, tokenOutsider]) {
        expect(logs).not.toContain(token);
      }
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  }, 30_000);

  it('DELETE /api/v1/teams/:id/members/:userId con el id propio abandona con 204, aplica RLS y protege al último administrador', async () => {
    const adminA = await createTestUser('abandono-admin-a');
    const adminB = await createTestUser('abandono-admin-b');
    const member = await createTestUser('abandono-integrante');
    const tokenAdminA = await signInTestUser(adminA.email);
    const tokenAdminB = await signInTestUser(adminB.email);
    const tokenMember = await signInTestUser(member.email);
    const app = createApp();

    const created = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenAdminA}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Equipo Abandonos' }),
      },
      apiEnv,
    );
    expect(created.status).toBe(201);
    const team = TeamResponseSchema.parse(await created.json());
    await insertMembershipAsAdmin(team.id, adminB.id, 'ADMIN');
    await insertMembershipAsAdmin(team.id, member.id, 'INTEGRANTE');

    const fetchSpy: Mock<typeof fetch> = vi.fn<typeof fetch>((input, init) => fetch(input, init));
    const abandonApp = createApp({ fetchFn: fetchSpy });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const deleteSelf = (userId: string, token: string) =>
        abandonApp.request(
          `https://api.finteam.test/api/v1/teams/${team.id}/members/${userId}`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          },
          apiEnv,
        );

      const readMembership = async (userId: string) => {
        const response = await fetch(
          `${supabaseUrl}/rest/v1/IntegrantesEquipo?EquipoId=eq.${encodeURIComponent(team.id)}&UsuarioId=eq.${encodeURIComponent(userId)}&select=Id,Estado,Rol,FechaRetiro,FechaIngreso`,
          { headers: adminHeaders() },
        );
        expect(response.status).toBe(200);
        return z
          .array(
            z.object({
              Id: z.uuid(),
              Estado: z.string(),
              Rol: z.string(),
              FechaRetiro: z.string().nullable(),
              FechaIngreso: z.string(),
            }),
          )
          .parse(await response.json());
      };

      fetchSpy.mockClear();
      const memberLeft = await deleteSelf(member.id, tokenMember);
      expect(memberLeft.status).toBe(204);
      expect(memberLeft.headers.get('cache-control')).toBe('no-store');
      expect(await memberLeft.text()).toBe('');
      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);
      const abandonRpcCall = fetchSpy.mock.calls.find(([input]) =>
        requestUrl(input).includes('/rest/v1/rpc/abandonar_equipo'),
      );
      expect(abandonRpcCall).toBeDefined();
      const abandonRpcHeaders = abandonRpcCall?.[1]?.headers as Record<string, string>;
      expect(abandonRpcHeaders['Authorization']).toBe(`Bearer ${tokenMember}`);
      expect(JSON.stringify(abandonRpcCall?.[1]?.body ?? '')).not.toContain(tokenMember);
      expect(
        fetchSpy.mock.calls.some(([input]) => requestUrl(input).includes('retirar_integrante')),
      ).toBe(false);

      const memberMembership = await readMembership(member.id);
      expect(memberMembership).toHaveLength(1);
      expect(memberMembership[0]?.Estado).toBe('RETIRADO');
      expect(memberMembership[0]?.Rol).toBe('INTEGRANTE');
      expect(memberMembership[0]?.FechaRetiro).toBeTruthy();

      const membersAfterLeave = await fetch(
        `${supabaseUrl}/rest/v1/IntegrantesEquipo?EquipoId=eq.${encodeURIComponent(team.id)}&select=Id`,
        { headers: adminHeaders() },
      ).then(async (response) => {
        expect(response.status).toBe(200);
        return z.array(z.object({ Id: z.uuid() })).parse(await response.json());
      });
      expect(membersAfterLeave).toHaveLength(3);

      const retiredMembers = await abandonApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/members`,
        { headers: { Authorization: `Bearer ${tokenMember}` } },
        apiEnv,
      );
      expect(retiredMembers.status).toBe(404);
      expect(ProblemDetailsSchema.parse(await retiredMembers.json()).code).toBe(
        'equipo_no_encontrado',
      );

      const retiredTeams = await abandonApp.request(
        'https://api.finteam.test/api/v1/me/teams',
        { headers: { Authorization: `Bearer ${tokenMember}` } },
        apiEnv,
      );
      expect(retiredTeams.status).toBe(200);
      expect(TeamListResponseSchema.parse(await retiredTeams.json())).toEqual([]);

      const memberLeavesAgain = await deleteSelf(member.id, tokenMember);
      expect(memberLeavesAgain.status).toBe(404);
      expect(ProblemDetailsSchema.parse(await memberLeavesAgain.json()).code).toBe(
        'equipo_no_encontrado',
      );

      const adminBLeft = await deleteSelf(adminB.id, tokenAdminB);
      expect(adminBLeft.status).toBe(204);
      expect(await adminBLeft.text()).toBe('');
      const adminBMembership = await readMembership(adminB.id);
      expect(adminBMembership[0]?.Estado).toBe('RETIRADO');
      expect(adminBMembership[0]?.Rol).toBe('ADMIN');
      expect(adminBMembership[0]?.FechaRetiro).toBeTruthy();

      const lastAdmin = await deleteSelf(adminA.id, tokenAdminA);
      expect(lastAdmin.status).toBe(409);
      const lastAdminBody = ProblemDetailsSchema.parse(await lastAdmin.json());
      expect(lastAdminBody.code).toBe('ultimo_administrador');
      expect(lastAdminBody.detail).toBe(
        'No puedes abandonar el equipo siendo el último administrador. Debes nombrar a otro administrador o cerrar el equipo.',
      );
      expect(lastAdminBody.requestId).toBe(lastAdmin.headers.get('x-request-id'));

      const adminAMembership = await readMembership(adminA.id);
      expect(adminAMembership[0]?.Estado).toBe('ACTIVO');
      expect(adminAMembership[0]?.FechaRetiro).toBeNull();

      const logs = JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls]);
      for (const token of [tokenAdminA, tokenAdminB, tokenMember]) {
        expect(logs).not.toContain(token);
      }
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  }, 30_000);

  it('POST /api/v1/teams/:id/invitations guarda solo el hash, valida conflictos y permisos', async () => {
    const admin = await createTestUser('inv-admin');
    const member = await createTestUser('inv-integrante');
    const outsider = await createTestUser('inv-ajeno');
    const tokenAdmin = await signInTestUser(admin.email);
    const tokenMember = await signInTestUser(member.email);
    const tokenOutsider = await signInTestUser(outsider.email);
    const app = createApp();

    const created = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Equipo Invitaciones' }),
      },
      apiEnv,
    );
    expect(created.status).toBe(201);
    const team = TeamResponseSchema.parse(await created.json());
    await insertMembershipAsAdmin(team.id, member.id, 'INTEGRANTE');

    const fetchSpy: Mock<typeof fetch> = vi.fn<typeof fetch>((input, init) => fetch(input, init));
    const inviteApp = createApp({ fetchFn: fetchSpy });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const first = await inviteApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: '  Invitado@Example.COM  ' }),
        },
        apiEnv,
      );
      expect(first.status).toBe(201);
      expect(first.headers.get('cache-control')).toBe('no-store');
      const invitation = CreateInvitationResponseSchema.parse(await first.json());
      expect(invitation).toMatchObject({
        teamId: team.id,
        email: 'invitado@example.com',
        status: 'PENDIENTE',
      });
      const rawToken = invitation.link.split('/').pop() ?? '';
      expect(rawToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(invitation.link).toMatch(/^http:\/\/localhost:4200\/invitar\/[A-Za-z0-9_-]{43}$/);
      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);

      const tokenHash = await hashInvitationToken(rawToken);
      const storedResponse = await fetch(
        `${supabaseUrl}/rest/v1/Invitaciones?Id=eq.${encodeURIComponent(invitation.id)}&select=TokenHash,Email,Estado,FechaExpiracion`,
        { headers: adminHeaders() },
      );
      expect(storedResponse.status).toBe(200);
      const stored = z
        .array(
          z.object({
            TokenHash: z.string(),
            Email: z.string(),
            Estado: z.string(),
            FechaExpiracion: z.string(),
          }),
        )
        .parse(await storedResponse.json());
      expect(stored).toHaveLength(1);
      expect(stored[0]?.TokenHash).toBe(tokenHash);
      expect(JSON.stringify(stored)).not.toContain(rawToken);
      expect(stored[0]?.Email).toBe('invitado@example.com');
      expect(stored[0]?.Estado).toBe('PENDIENTE');
      const expiresInMs = new Date(stored[0]?.FechaExpiracion ?? 0).getTime() - Date.now();
      expect(expiresInMs).toBeGreaterThan(6.9 * 24 * 60 * 60 * 1000);
      expect(expiresInMs).toBeLessThan(7.1 * 24 * 60 * 60 * 1000);

      const rpcCall = fetchSpy.mock.calls.find(([input]) =>
        requestUrl(input).includes('/rest/v1/rpc/crear_invitacion'),
      );
      expect(rpcCall).toBeDefined();
      const rpcHeaders = rpcCall?.[1]?.headers as Record<string, string>;
      expect(rpcHeaders['apikey']).toBe(anonKey);
      expect(rpcHeaders['Authorization']).toBe(`Bearer ${tokenAdmin}`);

      const duplicate = await inviteApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'INVITADO@example.com' }),
        },
        apiEnv,
      );
      expect(duplicate.status).toBe(409);
      expect(ProblemDetailsSchema.parse(await duplicate.json()).code).toBe('invitacion_pendiente');

      const alreadyMember = await inviteApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: member.email }),
        },
        apiEnv,
      );
      expect(alreadyMember.status).toBe(409);
      expect(ProblemDetailsSchema.parse(await alreadyMember.json()).code).toBe('ya_es_integrante');

      const expiredUpdate = await fetch(
        `${supabaseUrl}/rest/v1/Invitaciones?Id=eq.${encodeURIComponent(invitation.id)}`,
        {
          method: 'PATCH',
          headers: { ...adminHeaders(), Prefer: 'return=minimal' },
          body: JSON.stringify({ FechaExpiracion: new Date(Date.now() - 1000).toISOString() }),
        },
      );
      expect(expiredUpdate.status).toBe(204);

      const renewed = await inviteApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'invitado@example.com' }),
        },
        apiEnv,
      );
      expect(renewed.status).toBe(201);
      const renewedInvitation = CreateInvitationResponseSchema.parse(await renewed.json());
      expect(renewedInvitation.id).not.toBe(invitation.id);
      expect(renewedInvitation.link).not.toBe(invitation.link);

      const oldRowResponse = await fetch(
        `${supabaseUrl}/rest/v1/Invitaciones?Id=eq.${encodeURIComponent(invitation.id)}&select=Estado`,
        { headers: adminHeaders() },
      );
      expect(z.array(z.object({ Estado: z.string() })).parse(await oldRowResponse.json())).toEqual([
        { Estado: 'EXPIRADA' },
      ]);

      const nonAdmin = await inviteApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenMember}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'otro@example.com' }),
        },
        apiEnv,
      );
      expect(nonAdmin.status).toBe(403);
      expect(ProblemDetailsSchema.parse(await nonAdmin.json()).code).toBe('no_autorizado');

      const outsiderResponse = await inviteApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tokenOutsider}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ email: 'otro@example.com' }),
        },
        apiEnv,
      );
      expect(outsiderResponse.status).toBe(404);
      expect(ProblemDetailsSchema.parse(await outsiderResponse.json()).code).toBe(
        'equipo_no_encontrado',
      );

      const dataAdmin = createUserDataClient({ supabaseUrl, anonKey }, tokenAdmin);
      const dataMember = createUserDataClient({ supabaseUrl, anonKey }, tokenMember);
      const dataOutsider = createUserDataClient({ supabaseUrl, anonKey }, tokenOutsider);
      const InvitationRowSchema = z.object({ Id: z.uuid(), Email: z.string() });
      const visibleToAdmin = await dataAdmin.select(
        'Invitaciones',
        { columns: 'Id,Email', filters: { EquipoId: `eq.${team.id}` } },
        InvitationRowSchema,
      );
      expect(visibleToAdmin).toHaveLength(2);
      expect(
        await dataMember.select(
          'Invitaciones',
          { columns: 'Id,Email', filters: { EquipoId: `eq.${team.id}` } },
          InvitationRowSchema,
        ),
      ).toEqual([]);
      expect(
        await dataOutsider.select(
          'Invitaciones',
          { columns: 'Id,Email', filters: { EquipoId: `eq.${team.id}` } },
          InvitationRowSchema,
        ),
      ).toEqual([]);

      const directInsert = await fetch(`${supabaseUrl}/rest/v1/Invitaciones`, {
        method: 'POST',
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${tokenAdmin}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({
          EquipoId: team.id,
          Email: 'directo@example.com',
          InvitadoPor: admin.id,
          TokenHash: 'b'.repeat(64),
          Estado: 'PENDIENTE',
          FechaExpiracion: new Date(Date.now() + 86_400_000).toISOString(),
        }),
      });
      expect(directInsert.status).toBeGreaterThanOrEqual(400);

      const limitTeamResponse = await app.request(
        'https://api.finteam.test/api/v1/teams',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Equipo Limite' }),
        },
        apiEnv,
      );
      expect(limitTeamResponse.status).toBe(201);
      const limitTeam = TeamResponseSchema.parse(await limitTeamResponse.json());
      for (let index = 0; index < 19; index += 1) {
        const suffix = crypto.randomUUID().replace(/-/g, '');
        const inserted = await fetch(`${supabaseUrl}/rest/v1/Invitaciones`, {
          method: 'POST',
          headers: { ...adminHeaders(), Prefer: 'return=minimal' },
          body: JSON.stringify({
            EquipoId: limitTeam.id,
            Email: `pendiente-${index}@example.com`,
            InvitadoPor: admin.id,
            TokenHash: `${suffix}${suffix}`,
            Estado: 'PENDIENTE',
            FechaExpiracion: new Date(Date.now() + 86_400_000).toISOString(),
          }),
        });
        expect(inserted.status).toBe(201);
      }
      const overLimit = await inviteApp.request(
        `https://api.finteam.test/api/v1/teams/${limitTeam.id}/invitations`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'sobra@example.com' }),
        },
        apiEnv,
      );
      expect(overLimit.status).toBe(409);
      expect(ProblemDetailsSchema.parse(await overLimit.json()).code).toBe('limite_integrantes');

      const closedUpdate = await fetch(
        `${supabaseUrl}/rest/v1/Equipos?Id=eq.${encodeURIComponent(team.id)}`,
        {
          method: 'PATCH',
          headers: { ...adminHeaders(), Prefer: 'return=minimal' },
          body: JSON.stringify({ Estado: 'CERRADO' }),
        },
      );
      expect(closedUpdate.status).toBe(204);
      const closed = await inviteApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'cerrado@example.com' }),
        },
        apiEnv,
      );
      expect(closed.status).toBe(409);
      expect(ProblemDetailsSchema.parse(await closed.json()).code).toBe('equipo_cerrado');

      const logs = JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls]);
      expect(logs).not.toContain(tokenAdmin);
      expect(logs).not.toContain(tokenMember);
      expect(logs).not.toContain(tokenOutsider);
      expect(logs).not.toContain(rawToken);
      expect(logs).not.toContain(renewedInvitation.link);
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  }, 30_000);

  it('GET/DELETE /teams/:id/invitations lista, oculta vencidas como EXPIRADA y cancela solo pendientes', async () => {
    const admin = await createTestUser('listar-inv-admin');
    const member = await createTestUser('listar-inv-integrante');
    const outsider = await createTestUser('listar-inv-ajeno');
    const tokenAdmin = await signInTestUser(admin.email);
    const tokenMember = await signInTestUser(member.email);
    const tokenOutsider = await signInTestUser(outsider.email);
    const app = createApp();

    const created = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Equipo Listar Invitaciones' }),
      },
      apiEnv,
    );
    expect(created.status).toBe(201);
    const team = TeamResponseSchema.parse(await created.json());
    await insertMembershipAsAdmin(team.id, member.id, 'INTEGRANTE');
    await updateProfileAsAdmin(admin.id, admin.name, admin.avatar);

    const pendingResponse = await app.request(
      `https://api.finteam.test/api/v1/teams/${team.id}/invitations`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'pendiente@example.com' }),
      },
      apiEnv,
    );
    expect(pendingResponse.status).toBe(201);
    const pending = CreateInvitationResponseSchema.parse(await pendingResponse.json());

    const insertAsAdmin = async (payload: Record<string, unknown>) => {
      const response = await fetch(`${supabaseUrl}/rest/v1/Invitaciones`, {
        method: 'POST',
        headers: { ...adminHeaders(), Prefer: 'return=representation' },
        body: JSON.stringify(payload),
      });
      expect(response.status).toBe(201);
      const rows = z.array(z.object({ Id: z.uuid() })).parse(await response.json());
      return rows[0]?.Id ?? '';
    };
    const acceptedId = await insertAsAdmin({
      EquipoId: team.id,
      Email: 'aceptada@example.com',
      InvitadoPor: admin.id,
      TokenHash: 'c'.repeat(64),
      Estado: 'ACEPTADA',
      FechaExpiracion: new Date(Date.now() + 86_400_000).toISOString(),
    });
    const expiredId = await insertAsAdmin({
      EquipoId: team.id,
      Email: 'vencida@example.com',
      InvitadoPor: admin.id,
      TokenHash: 'd'.repeat(64),
      Estado: 'PENDIENTE',
      FechaExpiracion: new Date(Date.now() - 86_400_000).toISOString(),
    });

    const fetchSpy: Mock<typeof fetch> = vi.fn<typeof fetch>((input, init) => fetch(input, init));
    const listApp = createApp({ fetchFn: fetchSpy });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const listResponse = await listApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations`,
        { headers: { Authorization: `Bearer ${tokenAdmin}` } },
        apiEnv,
      );
      expect(listResponse.status).toBe(200);
      expect(listResponse.headers.get('cache-control')).toBe('no-store');
      const invitations = TeamInvitationListResponseSchema.parse(await listResponse.json());
      expect(invitations).toHaveLength(3);
      const byId = new Map(invitations.map((item) => [item.id, item]));
      expect(byId.get(pending.id)).toMatchObject({
        id: pending.id,
        teamId: team.id,
        email: 'pendiente@example.com',
        status: 'PENDIENTE',
        invitedBy: { id: admin.id, name: admin.name, email: admin.email },
      });
      expect(byId.get(acceptedId)?.status).toBe('ACEPTADA');
      expect(byId.get(expiredId)?.status).toBe('EXPIRADA');
      for (const invitation of invitations) {
        expect(new Date(invitation.createdAt).toISOString()).toBe(invitation.createdAt);
        expect(new Date(invitation.expiresAt).toISOString()).toBe(invitation.expiresAt);
      }
      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);

      fetchSpy.mockClear();
      const memberList = await listApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations`,
        { headers: { Authorization: `Bearer ${tokenMember}` } },
        apiEnv,
      );
      expect(memberList.status).toBe(403);
      expect(ProblemDetailsSchema.parse(await memberList.json()).code).toBe('no_autorizado');
      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);

      fetchSpy.mockClear();
      const outsiderList = await listApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations`,
        { headers: { Authorization: `Bearer ${tokenOutsider}` } },
        apiEnv,
      );
      expect(outsiderList.status).toBe(404);
      expect(ProblemDetailsSchema.parse(await outsiderList.json()).code).toBe(
        'equipo_no_encontrado',
      );
      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);

      fetchSpy.mockClear();
      const cancelResponse = await listApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations/${pending.id}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${tokenAdmin}` } },
        apiEnv,
      );
      expect(cancelResponse.status).toBe(200);
      expect(cancelResponse.headers.get('cache-control')).toBe('no-store');
      expect(InvitationSchema.parse(await cancelResponse.json()).status).toBe('CANCELADA');
      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);

      const storedResponse = await fetch(
        `${supabaseUrl}/rest/v1/Invitaciones?Id=eq.${encodeURIComponent(pending.id)}&select=Estado`,
        { headers: adminHeaders() },
      );
      expect(z.array(z.object({ Estado: z.string() })).parse(await storedResponse.json())).toEqual([
        { Estado: 'CANCELADA' },
      ]);

      const cancelAgain = await listApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations/${pending.id}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${tokenAdmin}` } },
        apiEnv,
      );
      expect(cancelAgain.status).toBe(409);
      expect(ProblemDetailsSchema.parse(await cancelAgain.json()).code).toBe(
        'invitacion_no_pendiente',
      );

      const cancelAccepted = await listApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations/${acceptedId}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${tokenAdmin}` } },
        apiEnv,
      );
      expect(cancelAccepted.status).toBe(409);

      const cancelExpired = await listApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations/${expiredId}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${tokenAdmin}` } },
        apiEnv,
      );
      expect(cancelExpired.status).toBe(409);

      const cancelMember = await listApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations/${acceptedId}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${tokenMember}` } },
        apiEnv,
      );
      expect(cancelMember.status).toBe(403);
      expect(ProblemDetailsSchema.parse(await cancelMember.json()).code).toBe('no_autorizado');

      const cancelOutsider = await listApp.request(
        `https://api.finteam.test/api/v1/teams/${team.id}/invitations/${acceptedId}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${tokenOutsider}` } },
        apiEnv,
      );
      expect(cancelOutsider.status).toBe(404);

      const logs = JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls]);
      expect(logs).not.toContain(tokenAdmin);
      expect(logs).not.toContain(tokenMember);
      expect(logs).not.toContain(tokenOutsider);
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  }, 30_000);

  it('GET /invitations/:token consulta con anon sin sesión, enmascara el correo y responde 404/410', async () => {
    const admin = await createTestUser('publico-admin');
    const tokenAdmin = await signInTestUser(admin.email);
    const app = createApp();
    await updateProfileAsAdmin(admin.id, 'Ana Invitadora', null);

    const created = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Equipo Público' }),
      },
      apiEnv,
    );
    expect(created.status).toBe(201);
    const team = TeamResponseSchema.parse(await created.json());

    const invitedResponse = await app.request(
      `https://api.finteam.test/api/v1/teams/${team.id}/invitations`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'invitado.secreto@example.com' }),
      },
      apiEnv,
    );
    expect(invitedResponse.status).toBe(201);
    const invited = CreateInvitationResponseSchema.parse(await invitedResponse.json());
    const rawToken = invited.link.split('/').pop() ?? '';
    expect(rawToken).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const fetchSpy: Mock<typeof fetch> = vi.fn<typeof fetch>((input, init) => fetch(input, init));
    const publicApp = createApp({ fetchFn: fetchSpy });
    const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const response = await publicApp.request(
        `https://api.finteam.test/api/v1/invitations/${rawToken}`,
        {},
        apiEnv,
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      const body = PublicInvitationSchema.parse(await response.json());
      expect(body).toEqual({
        teamName: 'Equipo Público',
        invitedByName: 'Ana Invitadora',
        maskedEmail: 'i***@example.com',
        status: 'PENDIENTE',
      });
      expect(JSON.stringify(body)).not.toContain('invitado.secreto@example.com');
      expect(JSON.stringify(body)).not.toContain(admin.email);
      expect(JSON.stringify(body)).not.toContain(rawToken);
      expect(Object.keys(body).sort()).toEqual([
        'invitedByName',
        'maskedEmail',
        'status',
        'teamName',
      ]);

      expect(fetchSpy.mock.calls.length).toBeLessThanOrEqual(3);
      const rpcCall = fetchSpy.mock.calls.find(([input]) =>
        requestUrl(input).includes('/rest/v1/rpc/consultar_invitacion'),
      );
      expect(rpcCall).toBeDefined();
      const rpcHeaders = rpcCall?.[1]?.headers as Record<string, string>;
      expect(rpcHeaders['apikey']).toBe(anonKey);
      expect(rpcHeaders['Authorization']).toBeUndefined();
      const rpcBody = typeof rpcCall?.[1]?.body === 'string' ? rpcCall[1].body : '';
      expect(rpcBody).not.toContain(rawToken);
      expect(rpcBody).toContain(await hashInvitationToken(rawToken));

      const invalid = await publicApp.request(
        'https://api.finteam.test/api/v1/invitations/corto',
        {},
        apiEnv,
      );
      expect(invalid.status).toBe(404);
      expect(ProblemDetailsSchema.parse(await invalid.json()).instance).toBe(
        '/api/v1/invitations/{token}',
      );

      const nonexistentToken = 'Z'.repeat(43);
      const nonexistent = await publicApp.request(
        `https://api.finteam.test/api/v1/invitations/${nonexistentToken}`,
        {},
        apiEnv,
      );
      expect(nonexistent.status).toBe(404);
      const nonexistentBody = ProblemDetailsSchema.parse(await nonexistent.json());
      expect(nonexistentBody.code).toBe('invitacion_no_encontrada');
      expect(nonexistentBody.instance).toBe('/api/v1/invitations/{token}');
      expect(JSON.stringify(nonexistentBody)).not.toContain(nonexistentToken);

      const updateInvitation = async (payload: Record<string, unknown>) => {
        const update = await fetch(
          `${supabaseUrl}/rest/v1/Invitaciones?Id=eq.${encodeURIComponent(invited.id)}`,
          {
            method: 'PATCH',
            headers: { ...adminHeaders(), Prefer: 'return=minimal' },
            body: JSON.stringify(payload),
          },
        );
        expect(update.status).toBe(204);
      };

      const goneCases: readonly [string, string][] = [
        ['EXPIRADA', 'invitacion_expirada'],
        ['CANCELADA', 'invitacion_cancelada'],
        ['ACEPTADA', 'invitacion_aceptada'],
        ['RECHAZADA', 'invitacion_rechazada'],
      ];
      for (const [status, code] of goneCases) {
        await updateInvitation(
          status === 'EXPIRADA'
            ? {
                Estado: 'PENDIENTE',
                FechaExpiracion: new Date(Date.now() - 86_400_000).toISOString(),
              }
            : { Estado: status, FechaExpiracion: new Date(Date.now() + 86_400_000).toISOString() },
        );
        const gone = await publicApp.request(
          `https://api.finteam.test/api/v1/invitations/${rawToken}`,
          {},
          apiEnv,
        );
        expect(gone.status).toBe(410);
        expect(gone.headers.get('cache-control')).toBe('no-store');
        const problem = ProblemDetailsSchema.parse(await gone.json());
        expect(problem.code).toBe(code);
        expect(problem.detail).toContain(status);
        expect(problem.instance).toBe('/api/v1/invitations/{token}');
      }

      const logs = JSON.stringify([...consoleInfo.mock.calls, ...consoleError.mock.calls]);
      expect(logs).not.toContain(rawToken);
      expect(logs).not.toContain(invited.link);
      expect(logs).not.toContain(nonexistentToken);
      expect(logs).not.toContain(tokenAdmin);

      const anonTable = await fetch(`${supabaseUrl}/rest/v1/Invitaciones?select=Id`, {
        headers: { apikey: anonKey, Accept: 'application/json' },
      });
      expect(anonTable.status).toBeGreaterThanOrEqual(400);
      const anonRpc = await fetch(`${supabaseUrl}/rest/v1/rpc/consultar_invitacion`, {
        method: 'POST',
        headers: { apikey: anonKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ token_hash: await hashInvitationToken(rawToken) }),
      });
      expect(anonRpc.status).toBe(200);
      expect(await anonRpc.json()).toMatchObject({ Equipo: 'Equipo Público' });
    } finally {
      consoleInfo.mockRestore();
      consoleError.mockRestore();
    }
  }, 30_000);

  it('POST /teams, GET /me/teams y GET /teams/:id/members sin token responden 401 problem+json', async () => {
    const app = createApp();

    const postResponse = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Hogar' }),
      },
      apiEnv,
    );
    expect(postResponse.status).toBe(401);
    expect(ProblemDetailsSchema.parse(await postResponse.json()).code).toBe('token_ausente');

    const getResponse = await app.request('https://api.finteam.test/api/v1/me/teams', {}, apiEnv);
    expect(getResponse.status).toBe(401);
    expect(ProblemDetailsSchema.parse(await getResponse.json()).code).toBe('token_ausente');

    const membersResponse = await app.request(
      'https://api.finteam.test/api/v1/teams/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/members',
      {},
      apiEnv,
    );
    expect(membersResponse.status).toBe(401);
    expect(ProblemDetailsSchema.parse(await membersResponse.json()).code).toBe('token_ausente');

    const invitationsResponse = await app.request(
      'https://api.finteam.test/api/v1/teams/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/invitations',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' },
      apiEnv,
    );
    expect(invitationsResponse.status).toBe(401);
    expect(ProblemDetailsSchema.parse(await invitationsResponse.json()).code).toBe('token_ausente');
  });

  it('POST /invitations/:token/accept y /reject aplican correo exacto, idempotencia y 409/410 contra Supabase local', async () => {
    const owner = await createTestUser('respuesta-admin');
    const invited = await createTestUser('respuesta-invitado');
    const outsider = await createTestUser('respuesta-otro');
    const tokenOwner = await signInTestUser(owner.email);
    const tokenInvited = await signInTestUser(invited.email);
    const tokenOutsider = await signInTestUser(outsider.email);
    await updateProfileAsAdmin(owner.id, 'Admin Respuestas', null);
    const app = createApp();

    const createTeam = async (name: string) => {
      const response = await app.request(
        'https://api.finteam.test/api/v1/teams',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenOwner}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name }),
        },
        apiEnv,
      );
      expect(response.status).toBe(201);
      return TeamResponseSchema.parse(await response.json());
    };

    const invite = async (teamId: string, email: string) => {
      const response = await app.request(
        `https://api.finteam.test/api/v1/teams/${teamId}/invitations`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${tokenOwner}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email }),
        },
        apiEnv,
      );
      expect(response.status).toBe(201);
      const body = CreateInvitationResponseSchema.parse(await response.json());
      return { id: body.id, token: body.link.split('/').pop() ?? '' };
    };

    const respond = (token: string, authToken: string, action: 'accept' | 'reject') =>
      app.request(
        `https://api.finteam.test/api/v1/invitations/${token}/${action}`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${authToken}` },
        },
        apiEnv,
      );

    const adminGet = async <T>(path: string): Promise<T> => {
      const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
        headers: adminHeaders(),
      });
      expect(response.status).toBe(200);
      return response.json();
    };

    const adminPatch = async (path: string, payload: Record<string, unknown>) => {
      const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
        method: 'PATCH',
        headers: { ...adminHeaders(), Prefer: 'return=minimal' },
        body: JSON.stringify(payload),
      });
      expect(response.status).toBe(204);
    };

    const teamAccept = await createTeam('Equipo Aceptar');
    const invitationAccept = await invite(teamAccept.id, invited.email);

    const mismatch = await respond(invitationAccept.token, tokenOutsider, 'accept');
    expect(mismatch.status).toBe(403);
    const mismatchBody = ProblemDetailsSchema.parse(await mismatch.json());
    expect(mismatchBody.code).toBe('correo_no_coincide');
    expect(mismatchBody.maskedEmail).toBe(`${invited.email[0]}***@${invited.email.split('@')[1]}`);
    expect(JSON.stringify(mismatchBody)).not.toContain(invited.email);
    expect(mismatchBody.instance).toBe('/api/v1/invitations/{token}');

    const accepted = await respond(invitationAccept.token, tokenInvited, 'accept');
    expect(accepted.status).toBe(200);
    expect(accepted.headers.get('cache-control')).toBe('no-store');
    const acceptedBody = AcceptInvitationResponseSchema.parse(await accepted.json());
    expect(acceptedBody).toEqual({
      status: 'ACEPTADA',
      team: {
        id: teamAccept.id,
        name: 'Equipo Aceptar',
        status: 'ACTIVO',
        role: 'INTEGRANTE',
      },
    });

    const retried = await respond(invitationAccept.token, tokenInvited, 'accept');
    expect(retried.status).toBe(200);
    expect(AcceptInvitationResponseSchema.parse(await retried.json())).toEqual(acceptedBody);

    const memberships = await adminGet<Record<string, unknown>[]>(
      `IntegrantesEquipo?EquipoId=eq.${teamAccept.id}&UsuarioId=eq.${invited.id}&select=Estado,Rol`,
    );
    expect(memberships).toEqual([{ Estado: 'ACTIVO', Rol: 'INTEGRANTE' }]);
    const invitationStates = await adminGet<Record<string, unknown>[]>(
      `Invitaciones?Id=eq.${invitationAccept.id}&select=Estado,FechaRespuesta`,
    );
    expect(invitationStates).toHaveLength(1);
    expect(invitationStates[0]?.['Estado']).toBe('ACEPTADA');
    expect(invitationStates[0]?.['FechaRespuesta']).toBeTruthy();

    const mismatchReject = await respond(invitationAccept.token, tokenOutsider, 'reject');
    expect(mismatchReject.status).toBe(403);
    expect(ProblemDetailsSchema.parse(await mismatchReject.json()).code).toBe('correo_no_coincide');

    const nonexistent = await respond('Z'.repeat(43), tokenInvited, 'accept');
    expect(nonexistent.status).toBe(404);
    expect(ProblemDetailsSchema.parse(await nonexistent.json()).code).toBe(
      'invitacion_no_encontrada',
    );

    const teamReject = await createTeam('Equipo Rechazar');
    const invitationReject = await invite(teamReject.id, invited.email);
    const rejected = await respond(invitationReject.token, tokenInvited, 'reject');
    expect(rejected.status).toBe(200);
    expect(RejectInvitationResponseSchema.parse(await rejected.json())).toEqual({
      status: 'RECHAZADA',
    });
    const rejectedRetry = await respond(invitationReject.token, tokenInvited, 'reject');
    expect(rejectedRetry.status).toBe(200);
    expect(RejectInvitationResponseSchema.parse(await rejectedRetry.json())).toEqual({
      status: 'RECHAZADA',
    });
    const rejectedMembership = await adminGet<Record<string, unknown>[]>(
      `IntegrantesEquipo?EquipoId=eq.${teamReject.id}&UsuarioId=eq.${invited.id}&select=UsuarioId`,
    );
    expect(rejectedMembership).toEqual([]);
    const rejectedInvitation = await adminGet<Record<string, unknown>[]>(
      `Invitaciones?Id=eq.${invitationReject.id}&select=Estado,FechaRespuesta`,
    );
    expect(rejectedInvitation[0]?.['Estado']).toBe('RECHAZADA');
    expect(rejectedInvitation[0]?.['FechaRespuesta']).toBeTruthy();

    const acceptAfterReject = await respond(invitationReject.token, tokenInvited, 'accept');
    expect(acceptAfterReject.status).toBe(410);
    expect(ProblemDetailsSchema.parse(await acceptAfterReject.json()).code).toBe(
      'invitacion_rechazada',
    );

    const teamExpired = await createTeam('Equipo Vencido');
    const invitationExpired = await invite(teamExpired.id, invited.email);
    await adminPatch(`Invitaciones?Id=eq.${invitationExpired.id}`, {
      FechaExpiracion: new Date(Date.now() - 86_400_000).toISOString(),
    });
    const expired = await respond(invitationExpired.token, tokenInvited, 'accept');
    expect(expired.status).toBe(410);
    expect(ProblemDetailsSchema.parse(await expired.json()).code).toBe('invitacion_expirada');

    const teamClosed = await createTeam('Equipo Cerrado');
    const invitationClosed = await invite(teamClosed.id, invited.email);
    await updateTeamStatusAsAdmin(teamClosed.id, 'CERRADO');
    const closedAccept = await respond(invitationClosed.token, tokenInvited, 'accept');
    expect(closedAccept.status).toBe(409);
    expect(ProblemDetailsSchema.parse(await closedAccept.json()).code).toBe('equipo_cerrado');
    const closedReject = await respond(invitationClosed.token, tokenInvited, 'reject');
    expect(closedReject.status).toBe(409);
    expect(ProblemDetailsSchema.parse(await closedReject.json()).code).toBe('equipo_cerrado');
  }, 30_000);

  it('PATCH /teams/:id renombra y cierra el equipo, cancela invitaciones pendientes y conserva los datos', async () => {
    const admin = await createTestUser('equipo-admin');
    const member = await createTestUser('equipo-miembro');
    const outsider = await createTestUser('equipo-ajeno');
    const tokenAdmin = await signInTestUser(admin.email);
    const tokenMember = await signInTestUser(member.email);
    const tokenOutsider = await signInTestUser(outsider.email);
    await updateProfileAsAdmin(admin.id, 'Admin Equipo', null);
    await updateProfileAsAdmin(member.id, 'Miembro Equipo', null);
    const app = createApp();

    const createResponse = await app.request(
      'https://api.finteam.test/api/v1/teams',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Equipo Original' }),
      },
      apiEnv,
    );
    expect(createResponse.status).toBe(201);
    const team = TeamResponseSchema.parse(await createResponse.json());

    const inviteResponse = await app.request(
      `https://api.finteam.test/api/v1/teams/${team.id}/invitations`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenAdmin}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'pendiente-renombrado@example.com' }),
      },
      apiEnv,
    );
    expect(inviteResponse.status).toBe(201);
    const invitation = CreateInvitationResponseSchema.parse(await inviteResponse.json());
    await insertMembershipAsAdmin(team.id, member.id, 'INTEGRANTE');

    const patch = (teamId: string, token: string | null, body: unknown) =>
      app.request(
        `https://api.finteam.test/api/v1/teams/${teamId}`,
        {
          method: 'PATCH',
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        },
        apiEnv,
      );

    const myTeams = async (token: string) => {
      const response = await app.request(
        'https://api.finteam.test/api/v1/me/teams',
        { headers: { Authorization: `Bearer ${token}` } },
        apiEnv,
      );
      expect(response.status).toBe(200);
      return TeamListResponseSchema.parse(await response.json());
    };

    const noToken = await patch(team.id, null, { name: 'Equipo Renombrado' });
    expect(noToken.status).toBe(401);
    expect(ProblemDetailsSchema.parse(await noToken.json()).code).toBe('token_ausente');

    const invalidName = await patch(team.id, tokenAdmin, { name: '  ab  ' });
    expect(invalidName.status).toBe(400);
    expect(ProblemDetailsSchema.parse(await invalidName.json()).errors?.[0]?.path).toBe('name');

    const outsiderRename = await patch(team.id, tokenOutsider, { name: 'Equipo Ajeno' });
    expect(outsiderRename.status).toBe(404);
    expect(ProblemDetailsSchema.parse(await outsiderRename.json()).code).toBe(
      'equipo_no_encontrado',
    );

    const memberRename = await patch(team.id, tokenMember, { name: 'Equipo Miembro' });
    expect(memberRename.status).toBe(403);
    expect(ProblemDetailsSchema.parse(await memberRename.json()).code).toBe('no_autorizado');

    const renamed = await patch(team.id, tokenAdmin, { name: '  Equipo Renombrado  ' });
    expect(renamed.status).toBe(200);
    expect(renamed.headers.get('cache-control')).toBe('no-store');
    expect(TeamResponseSchema.parse(await renamed.json())).toEqual({
      id: team.id,
      name: 'Equipo Renombrado',
      status: 'ACTIVO',
      role: 'ADMIN',
    });
    expect((await myTeams(tokenMember)).find((item) => item.id === team.id)?.name).toBe(
      'Equipo Renombrado',
    );

    const wrongConfirmation = await patch(team.id, tokenAdmin, {
      status: 'CERRADO',
      name: 'Equipo Original',
    });
    expect(wrongConfirmation.status).toBe(400);
    const wrongBody = ProblemDetailsSchema.parse(await wrongConfirmation.json());
    expect(wrongBody.code).toBe('confirmacion_invalida');
    expect(wrongBody.errors?.[0]?.path).toBe('name');

    const memberClose = await patch(team.id, tokenMember, {
      status: 'CERRADO',
      name: 'Equipo Renombrado',
    });
    expect(memberClose.status).toBe(403);
    expect(ProblemDetailsSchema.parse(await memberClose.json()).code).toBe('no_autorizado');

    const closed = await patch(team.id, tokenAdmin, {
      status: 'CERRADO',
      name: 'Equipo Renombrado',
    });
    expect(closed.status).toBe(200);
    expect(closed.headers.get('cache-control')).toBe('no-store');
    expect(TeamResponseSchema.parse(await closed.json())).toEqual({
      id: team.id,
      name: 'Equipo Renombrado',
      status: 'CERRADO',
      role: 'ADMIN',
    });

    expect((await myTeams(tokenAdmin)).some((item) => item.id === team.id)).toBe(false);
    expect((await myTeams(tokenMember)).some((item) => item.id === team.id)).toBe(false);

    const closedInvitations = await fetch(
      `${supabaseUrl}/rest/v1/Invitaciones?Id=eq.${encodeURIComponent(invitation.id)}&select=Estado`,
      { headers: adminHeaders() },
    ).then(async (response) => {
      expect(response.status).toBe(200);
      return z.array(z.object({ Estado: z.string() })).parse(await response.json());
    });
    expect(closedInvitations).toEqual([{ Estado: 'CANCELADA' }]);

    const preservedTeam = await fetch(
      `${supabaseUrl}/rest/v1/Equipos?Id=eq.${encodeURIComponent(team.id)}&select=Nombre,Estado`,
      { headers: adminHeaders() },
    ).then(async (response) => {
      expect(response.status).toBe(200);
      return z
        .array(z.object({ Nombre: z.string(), Estado: z.string() }))
        .parse(await response.json());
    });
    expect(preservedTeam).toEqual([{ Nombre: 'Equipo Renombrado', Estado: 'CERRADO' }]);

    const preservedMembers = await fetch(
      `${supabaseUrl}/rest/v1/IntegrantesEquipo?EquipoId=eq.${encodeURIComponent(team.id)}&select=UsuarioId,Estado,Rol`,
      { headers: adminHeaders() },
    ).then(async (response) => {
      expect(response.status).toBe(200);
      return z
        .array(z.object({ UsuarioId: z.string(), Estado: z.string(), Rol: z.string() }))
        .parse(await response.json());
    });
    expect(preservedMembers).toHaveLength(2);
    expect(preservedMembers.every((item) => item.Estado === 'ACTIVO')).toBe(true);

    const renameClosed = await patch(team.id, tokenAdmin, { name: 'Otro Nombre' });
    expect(renameClosed.status).toBe(409);
    expect(ProblemDetailsSchema.parse(await renameClosed.json()).code).toBe('equipo_cerrado');
    const closeClosed = await patch(team.id, tokenAdmin, {
      status: 'CERRADO',
      name: 'Equipo Renombrado',
    });
    expect(closeClosed.status).toBe(409);
    expect(ProblemDetailsSchema.parse(await closeClosed.json()).code).toBe('equipo_cerrado');
  }, 30_000);
});
