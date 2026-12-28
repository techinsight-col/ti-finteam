import { afterAll, describe, expect, it, vi, type Mock } from 'vitest';
import { z } from 'zod';
import { MeResponseSchema, ProblemDetailsSchema } from '@finteam/contracts';
import { createApp, type ApiBindings } from '../../src/app';
import { createUserDataClient } from '../../src/data';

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
});
