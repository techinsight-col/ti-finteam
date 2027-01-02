import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  CreateInvitationResponseSchema,
  MeResponseSchema,
  ProblemDetailsSchema,
  PublicInvitationSchema,
  TeamListResponseSchema,
  TeamResponseSchema,
  type ProblemDetails,
} from '@finteam/contracts';
import { createApp, type ApiBindings } from '../../src/app';
import { hashInvitationToken } from '../../src/invitations/token';

/**
 * Suite de aislamiento y seguridad (US-1.17) contra el Supabase local.
 *
 * Usa el servicio Auth real (JWT ES256 + JWKS) y PostgREST con RLS para
 * demostrar que:
 *   - dos usuarios de equipos distintos no se leen ni se modifican entre sí
 *     (matriz por tabla, operación, ruta de la API y RPC directa);
 *   - un integrante no administrador no puede ejecutar ninguna operación de
 *     administración ni por API ni llamando directamente a la función;
 *   - anon no lee ninguna tabla y solo puede llamar a consultar_invitacion;
 *   - un JWT alterado, de otro proyecto, expirado, sin sub o malformado da 401;
 *   - los logs del Worker no contienen JWT ni tokens de invitación.
 *
 * Si Supabase local no está levantado se omite, salvo que
 * SUPABASE_INTEGRATION_REQUIRED=1 (CI).
 */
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

const AdminUserResponseSchema = z.object({ id: z.string().min(1) });
const GenerateLinkResponseSchema = z.object({ hashed_token: z.string().min(1) });
const SessionResponseSchema = z.object({ access_token: z.string().min(1) });
const PostgrestErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
});
const UsuarioRowSchema = z.object({
  Id: z.uuid(),
  Nombre: z.string(),
  Email: z.string(),
});
const EquipoRowSchema = z.object({
  Id: z.uuid(),
  Nombre: z.string(),
  Estado: z.string(),
});
const IntegranteRowSchema = z.object({
  EquipoId: z.uuid(),
  UsuarioId: z.uuid(),
  Rol: z.string(),
  Estado: z.string(),
});
const InvitacionRowSchema = z.object({
  Id: z.uuid(),
  EquipoId: z.uuid(),
  Email: z.string(),
  Estado: z.string(),
});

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

const created: { users: TestUser[] } = { users: [] };

function adminHeaders(): Record<string, string> {
  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
  };
}

function userHeaders(token: string, prefer?: string): Record<string, string> {
  return {
    apikey: anonKey,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...(prefer === undefined ? {} : { Prefer: prefer }),
  };
}

async function createTestUser(label: string): Promise<TestUser> {
  const suffix = crypto.randomUUID().slice(0, 8);
  const email = `seguridad-${label}-${suffix}@example.com`;
  const name = `Usuario Seguridad ${label}`;
  const avatar = `https://example.com/seguridad-${label}.png`;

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

async function insertMembershipAsAdmin(
  equipoId: string,
  usuarioId: string,
  rol: 'ADMIN' | 'INTEGRANTE',
): Promise<void> {
  const response = await fetch(`${supabaseUrl}/rest/v1/IntegrantesEquipo`, {
    method: 'POST',
    headers: { ...adminHeaders(), Prefer: 'return=minimal' },
    body: JSON.stringify({ EquipoId: equipoId, UsuarioId: usuarioId, Rol: rol, Estado: 'ACTIVO' }),
  });
  expect(response.status).toBe(201);
}

async function adminGetRows<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, { headers: adminHeaders() });
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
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

interface ApiCallOptions {
  readonly method?: string;
  readonly token?: string;
  readonly body?: unknown;
}

function requestApi(
  app: ReturnType<typeof createApp>,
  path: string,
  options: ApiCallOptions = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (options.token !== undefined) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  const init: RequestInit = { method: options.method ?? 'GET', headers };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  return Promise.resolve(app.request(`https://api.finteam.test${path}`, init, apiEnv));
}

async function expectProblem(
  response: Response,
  status: number,
  code: string,
): Promise<ProblemDetails> {
  expect(response.status).toBe(status);
  expect(response.headers.get('content-type')).toContain('application/problem+json');
  const body = ProblemDetailsSchema.parse(await response.json());
  expect(body.code).toBe(code);
  expect(body.requestId).toBe(response.headers.get('x-request-id'));
  return body;
}

async function expectPermissionDenied(response: Response): Promise<void> {
  expect([401, 403]).toContain(response.status);
  const body = await response.text();
  expect(body).toContain('permission denied');
}

async function expectRpcError(
  responsePromise: Promise<Response>,
  expectedMessage: string,
): Promise<void> {
  const response = await responsePromise;
  expect(response.status).toBe(400);
  const body = PostgrestErrorSchema.parse(await response.json());
  expect(body.message).toBe(expectedMessage);
}

function callRpc(
  fn: string,
  args: Readonly<Record<string, unknown>>,
  token: string | null,
): Promise<Response> {
  const headers: Record<string, string> = token
    ? userHeaders(token)
    : { apikey: anonKey, 'Content-Type': 'application/json' };
  return fetch(`${supabaseUrl}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(args),
  });
}

async function createTeamViaApi(
  app: ReturnType<typeof createApp>,
  token: string,
  name: string,
): Promise<z.infer<typeof TeamResponseSchema>> {
  const response = await requestApi(app, '/api/v1/teams', {
    method: 'POST',
    token,
    body: { name },
  });
  expect(response.status).toBe(201);
  return TeamResponseSchema.parse(await response.json());
}

async function createInvitationViaApi(
  app: ReturnType<typeof createApp>,
  token: string,
  teamId: string,
  email: string,
): Promise<z.infer<typeof CreateInvitationResponseSchema> & { readonly rawToken: string }> {
  const response = await requestApi(app, `/api/v1/teams/${teamId}/invitations`, {
    method: 'POST',
    token,
    body: { email },
  });
  expect(response.status).toBe(201);
  const invitation = CreateInvitationResponseSchema.parse(await response.json());
  const rawToken = invitation.link.split('/').pop() ?? '';
  expect(rawToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
  return { ...invitation, rawToken };
}

interface FixtureInvitation {
  readonly id: string;
  readonly email: string;
  readonly link: string;
  readonly rawToken: string;
}

interface Fixture {
  readonly suffix: string;
  readonly userA: TestUser;
  readonly userB: TestUser;
  readonly memberA: TestUser;
  readonly memberB: TestUser;
  readonly tokenA: string;
  readonly tokenB: string;
  readonly tokenMemberA: string;
  readonly teamA: z.infer<typeof TeamResponseSchema>;
  readonly teamB: z.infer<typeof TeamResponseSchema>;
  readonly invitationA: FixtureInvitation;
  readonly invitationB: FixtureInvitation;
}

interface InvalidTokens {
  readonly altered: string;
  readonly otherProject: string;
  readonly expired: string;
  readonly missingSub: string;
  readonly malformed: string;
}

let app: ReturnType<typeof createApp>;
let fixture: Fixture;
let invalidTokens: InvalidTokens;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeJwtSegment(segment: string): Record<string, unknown> {
  const padded = segment
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(segment.length / 4) * 4, '=');
  const decoded: unknown = JSON.parse(atob(padded));
  if (!isRecord(decoded)) {
    throw new Error('El segmento JWT no contiene un objeto JSON.');
  }
  return decoded;
}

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

async function signCustomJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKey: CryptoKey,
): Promise<string> {
  const signingInput = `${encodeJson(header)}.${encodeJson(payload)}`;
  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${toBase64Url(new Uint8Array(signature))}`;
}

beforeAll(async () => {
  if (!available) {
    return;
  }

  app = createApp();
  const suffix = crypto.randomUUID().slice(0, 8);

  const userA = await createTestUser('a');
  const userB = await createTestUser('b');
  const memberA = await createTestUser('miembro-a');
  const memberB = await createTestUser('miembro-b');
  const tokenA = await signInTestUser(userA.email);
  const tokenB = await signInTestUser(userB.email);
  const tokenMemberA = await signInTestUser(memberA.email);

  const teamA = await createTeamViaApi(app, tokenA, 'Equipo A Seguridad');
  const teamB = await createTeamViaApi(app, tokenB, 'Equipo B Seguridad');
  await insertMembershipAsAdmin(teamA.id, memberA.id, 'INTEGRANTE');
  await insertMembershipAsAdmin(teamB.id, memberB.id, 'INTEGRANTE');

  const invitationA = await createInvitationViaApi(
    app,
    tokenA,
    teamA.id,
    `invitado-a-${suffix}@example.com`,
  );
  const invitationB = await createInvitationViaApi(
    app,
    tokenB,
    teamB.id,
    `invitado-b-${suffix}@example.com`,
  );

  fixture = {
    suffix,
    userA,
    userB,
    memberA,
    memberB,
    tokenA,
    tokenB,
    tokenMemberA,
    teamA,
    teamB,
    invitationA: {
      id: invitationA.id,
      email: invitationA.email,
      link: invitationA.link,
      rawToken: invitationA.rawToken,
    },
    invitationB: {
      id: invitationB.id,
      email: invitationB.email,
      link: invitationB.link,
      rawToken: invitationB.rawToken,
    },
  };

  const attackerPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const [realHeaderPart, realPayloadPart, realSignaturePart] = tokenA.split('.');
  if (!realHeaderPart || !realPayloadPart || !realSignaturePart) {
    throw new Error('El JWT de Supabase local no tiene tres segmentos.');
  }
  const realHeader = decodeJwtSegment(realHeaderPart);
  const realPayload = decodeJwtSegment(realPayloadPart);
  const nowSeconds = Math.floor(Date.now() / 1000);

  const alteredPayload = { ...realPayload, sub: userB.id };
  const missingSubPayload: Record<string, unknown> = { ...realPayload };
  delete missingSubPayload['sub'];

  invalidTokens = {
    altered: `${realHeaderPart}.${encodeJson(alteredPayload)}.${realSignaturePart}`,
    otherProject: await signCustomJwt(
      realHeader,
      { ...realPayload, iss: 'https://otro-proyecto.supabase.co/auth/v1' },
      attackerPair.privateKey,
    ),
    expired: await signCustomJwt(
      realHeader,
      { ...realPayload, iat: nowSeconds - 7200, exp: nowSeconds - 60 },
      attackerPair.privateKey,
    ),
    missingSub: await signCustomJwt(realHeader, missingSubPayload, attackerPair.privateKey),
    malformed: 'esto-no-es-un-jwt',
  };
}, 30_000);

afterAll(async () => {
  if (available) {
    await deleteTestUsers();
  }
});

describe.skipIf(!available)(
  'suite de aislamiento y seguridad contra Supabase local (US-1.17)',
  () => {
    describe('matriz de aislamiento por tabla y operación en PostgREST', () => {
      it('Usuarios: A y B solo leen perfiles de su equipo y no pueden escribir perfiles ajenos', async () => {
        const rowsA = await fetch(`${supabaseUrl}/rest/v1/Usuarios?select=Id,Nombre,Email`, {
          headers: userHeaders(fixture.tokenA),
        }).then(async (response) => {
          expect(response.status).toBe(200);
          return z.array(UsuarioRowSchema).parse(await response.json());
        });
        const idsA = rowsA.map((row) => row.Id);
        expect(idsA).toContain(fixture.userA.id);
        expect(idsA).toContain(fixture.memberA.id);
        expect(idsA).not.toContain(fixture.userB.id);
        expect(idsA).not.toContain(fixture.memberB.id);

        const rowsB = await fetch(`${supabaseUrl}/rest/v1/Usuarios?select=Id,Nombre,Email`, {
          headers: userHeaders(fixture.tokenB),
        }).then(async (response) => {
          expect(response.status).toBe(200);
          return z.array(UsuarioRowSchema).parse(await response.json());
        });
        const idsB = rowsB.map((row) => row.Id);
        expect(idsB).toContain(fixture.userB.id);
        expect(idsB).toContain(fixture.memberB.id);
        expect(idsB).not.toContain(fixture.userA.id);
        expect(idsB).not.toContain(fixture.memberA.id);

        const insertUser = await fetch(`${supabaseUrl}/rest/v1/Usuarios`, {
          method: 'POST',
          headers: userHeaders(fixture.tokenA, 'return=minimal'),
          body: JSON.stringify({
            Id: crypto.randomUUID(),
            Nombre: 'Intruso',
            Email: `intruso-${fixture.suffix}@example.com`,
          }),
        });
        await expectPermissionDenied(insertUser);

        const updateUserB = await fetch(
          `${supabaseUrl}/rest/v1/Usuarios?Id=eq.${encodeURIComponent(fixture.userB.id)}`,
          {
            method: 'PATCH',
            headers: userHeaders(fixture.tokenA, 'return=representation'),
            body: JSON.stringify({ Nombre: 'Beto Hackeado' }),
          },
        );
        expect(updateUserB.status).toBe(200);
        const updatedRows = z.array(z.object({ Id: z.uuid() })).parse(await updateUserB.json());
        expect(updatedRows).toEqual([]);

        const deleteUserB = await fetch(
          `${supabaseUrl}/rest/v1/Usuarios?Id=eq.${encodeURIComponent(fixture.userB.id)}`,
          {
            method: 'DELETE',
            headers: userHeaders(fixture.tokenA, 'return=minimal'),
          },
        );
        await expectPermissionDenied(deleteUserB);

        const userBAfter = await adminGetRows(
          `Usuarios?Id=eq.${encodeURIComponent(fixture.userB.id)}&select=Id,Nombre,Email`,
          z.array(UsuarioRowSchema),
        );
        expect(userBAfter).toEqual([
          { Id: fixture.userB.id, Nombre: fixture.userB.name, Email: fixture.userB.email },
        ]);
      });

      it('Equipos: A y B solo leen su equipo y no pueden insertar, actualizar ni eliminar el ajeno', async () => {
        const teamsA = await fetch(`${supabaseUrl}/rest/v1/Equipos?select=Id,Nombre,Estado`, {
          headers: userHeaders(fixture.tokenA),
        }).then(async (response) => {
          expect(response.status).toBe(200);
          return z.array(EquipoRowSchema).parse(await response.json());
        });
        expect(teamsA.map((team) => team.Id)).toContain(fixture.teamA.id);
        expect(teamsA.map((team) => team.Id)).not.toContain(fixture.teamB.id);

        const teamsB = await fetch(`${supabaseUrl}/rest/v1/Equipos?select=Id,Nombre,Estado`, {
          headers: userHeaders(fixture.tokenB),
        }).then(async (response) => {
          expect(response.status).toBe(200);
          return z.array(EquipoRowSchema).parse(await response.json());
        });
        expect(teamsB.map((team) => team.Id)).toContain(fixture.teamB.id);
        expect(teamsB.map((team) => team.Id)).not.toContain(fixture.teamA.id);

        const insertTeam = await fetch(`${supabaseUrl}/rest/v1/Equipos`, {
          method: 'POST',
          headers: userHeaders(fixture.tokenA, 'return=minimal'),
          body: JSON.stringify({ Nombre: 'Equipo Intruso', CreadoPor: fixture.userA.id }),
        });
        await expectPermissionDenied(insertTeam);

        const updateTeamB = await fetch(
          `${supabaseUrl}/rest/v1/Equipos?Id=eq.${encodeURIComponent(fixture.teamB.id)}`,
          {
            method: 'PATCH',
            headers: userHeaders(fixture.tokenA, 'return=minimal'),
            body: JSON.stringify({ Nombre: 'Equipo Hackeado' }),
          },
        );
        await expectPermissionDenied(updateTeamB);

        const deleteTeamB = await fetch(
          `${supabaseUrl}/rest/v1/Equipos?Id=eq.${encodeURIComponent(fixture.teamB.id)}`,
          {
            method: 'DELETE',
            headers: userHeaders(fixture.tokenA, 'return=minimal'),
          },
        );
        await expectPermissionDenied(deleteTeamB);

        const teamBAfter = await adminGetRows(
          `Equipos?Id=eq.${encodeURIComponent(fixture.teamB.id)}&select=Id,Nombre,Estado`,
          z.array(EquipoRowSchema),
        );
        expect(teamBAfter).toEqual([
          { Id: fixture.teamB.id, Nombre: fixture.teamB.name, Estado: 'ACTIVO' },
        ]);
      });

      it('IntegrantesEquipo: A y B solo leen membresías de su equipo y no pueden escribir las ajenas', async () => {
        const membershipsA = await fetch(
          `${supabaseUrl}/rest/v1/IntegrantesEquipo?select=EquipoId,UsuarioId,Rol,Estado`,
          { headers: userHeaders(fixture.tokenA) },
        ).then(async (response) => {
          expect(response.status).toBe(200);
          return z.array(IntegranteRowSchema).parse(await response.json());
        });
        expect(membershipsA.every((row) => row.EquipoId === fixture.teamA.id)).toBe(true);
        expect(membershipsA.map((row) => row.UsuarioId)).toContain(fixture.memberA.id);
        expect(membershipsA.map((row) => row.UsuarioId)).not.toContain(fixture.userB.id);
        expect(membershipsA.map((row) => row.UsuarioId)).not.toContain(fixture.memberB.id);

        const membershipsB = await fetch(
          `${supabaseUrl}/rest/v1/IntegrantesEquipo?select=EquipoId,UsuarioId,Rol,Estado`,
          { headers: userHeaders(fixture.tokenB) },
        ).then(async (response) => {
          expect(response.status).toBe(200);
          return z.array(IntegranteRowSchema).parse(await response.json());
        });
        expect(membershipsB.every((row) => row.EquipoId === fixture.teamB.id)).toBe(true);
        expect(membershipsB.map((row) => row.UsuarioId)).toContain(fixture.memberB.id);
        expect(membershipsB.map((row) => row.UsuarioId)).not.toContain(fixture.userA.id);

        const insertMembership = await fetch(`${supabaseUrl}/rest/v1/IntegrantesEquipo`, {
          method: 'POST',
          headers: userHeaders(fixture.tokenA, 'return=minimal'),
          body: JSON.stringify({
            EquipoId: fixture.teamB.id,
            UsuarioId: fixture.userA.id,
            Rol: 'ADMIN',
            Estado: 'ACTIVO',
          }),
        });
        await expectPermissionDenied(insertMembership);

        const updateMembershipB = await fetch(
          `${supabaseUrl}/rest/v1/IntegrantesEquipo?EquipoId=eq.${encodeURIComponent(fixture.teamB.id)}&UsuarioId=eq.${encodeURIComponent(fixture.memberB.id)}`,
          {
            method: 'PATCH',
            headers: userHeaders(fixture.tokenA, 'return=minimal'),
            body: JSON.stringify({ Rol: 'ADMIN' }),
          },
        );
        await expectPermissionDenied(updateMembershipB);

        const deleteMembershipB = await fetch(
          `${supabaseUrl}/rest/v1/IntegrantesEquipo?EquipoId=eq.${encodeURIComponent(fixture.teamB.id)}&UsuarioId=eq.${encodeURIComponent(fixture.memberB.id)}`,
          {
            method: 'DELETE',
            headers: userHeaders(fixture.tokenA, 'return=minimal'),
          },
        );
        await expectPermissionDenied(deleteMembershipB);

        const membershipsBAfter = await adminGetRows(
          `IntegrantesEquipo?EquipoId=eq.${encodeURIComponent(fixture.teamB.id)}&select=EquipoId,UsuarioId,Rol,Estado`,
          z.array(IntegranteRowSchema),
        );
        expect(
          membershipsBAfter
            .map((row) => ({ UsuarioId: row.UsuarioId, Rol: row.Rol, Estado: row.Estado }))
            .sort((left, right) => left.UsuarioId.localeCompare(right.UsuarioId)),
        ).toEqual(
          [
            { UsuarioId: fixture.userB.id, Rol: 'ADMIN', Estado: 'ACTIVO' },
            { UsuarioId: fixture.memberB.id, Rol: 'INTEGRANTE', Estado: 'ACTIVO' },
          ].sort((left, right) => left.UsuarioId.localeCompare(right.UsuarioId)),
        );
      });

      it('Invitaciones: solo un admin lee las de su equipo y nadie puede escribir las ajenas', async () => {
        const invitationsA = await fetch(
          `${supabaseUrl}/rest/v1/Invitaciones?select=Id,EquipoId,Email,Estado`,
          { headers: userHeaders(fixture.tokenA) },
        ).then(async (response) => {
          expect(response.status).toBe(200);
          return z.array(InvitacionRowSchema).parse(await response.json());
        });
        expect(invitationsA.every((row) => row.EquipoId === fixture.teamA.id)).toBe(true);
        expect(invitationsA.map((row) => row.Id)).toContain(fixture.invitationA.id);
        expect(invitationsA.map((row) => row.Id)).not.toContain(fixture.invitationB.id);
        expect(invitationsA.map((row) => row.Email)).not.toContain(fixture.invitationB.email);

        const invitationsB = await fetch(
          `${supabaseUrl}/rest/v1/Invitaciones?select=Id,EquipoId,Email,Estado`,
          { headers: userHeaders(fixture.tokenB) },
        ).then(async (response) => {
          expect(response.status).toBe(200);
          return z.array(InvitacionRowSchema).parse(await response.json());
        });
        expect(invitationsB.every((row) => row.EquipoId === fixture.teamB.id)).toBe(true);
        expect(invitationsB.map((row) => row.Id)).toContain(fixture.invitationB.id);
        expect(invitationsB.map((row) => row.Id)).not.toContain(fixture.invitationA.id);
        expect(invitationsB.map((row) => row.Email)).not.toContain(fixture.invitationA.email);

        const invitationsAsMember = await fetch(`${supabaseUrl}/rest/v1/Invitaciones?select=Id`, {
          headers: userHeaders(fixture.tokenMemberA),
        }).then(async (response) => {
          expect(response.status).toBe(200);
          return z.array(z.object({ Id: z.uuid() })).parse(await response.json());
        });
        expect(invitationsAsMember).toEqual([]);

        const insertInvitation = await fetch(`${supabaseUrl}/rest/v1/Invitaciones`, {
          method: 'POST',
          headers: userHeaders(fixture.tokenA, 'return=minimal'),
          body: JSON.stringify({
            EquipoId: fixture.teamB.id,
            Email: `intruso-${fixture.suffix}@example.com`,
            InvitadoPor: fixture.userA.id,
            TokenHash: 'e'.repeat(64),
            Estado: 'PENDIENTE',
            FechaExpiracion: new Date(Date.now() + 86_400_000).toISOString(),
          }),
        });
        await expectPermissionDenied(insertInvitation);

        const updateInvitationB = await fetch(
          `${supabaseUrl}/rest/v1/Invitaciones?Id=eq.${encodeURIComponent(fixture.invitationB.id)}`,
          {
            method: 'PATCH',
            headers: userHeaders(fixture.tokenA, 'return=minimal'),
            body: JSON.stringify({ Estado: 'CANCELADA' }),
          },
        );
        await expectPermissionDenied(updateInvitationB);

        const deleteInvitationB = await fetch(
          `${supabaseUrl}/rest/v1/Invitaciones?Id=eq.${encodeURIComponent(fixture.invitationB.id)}`,
          {
            method: 'DELETE',
            headers: userHeaders(fixture.tokenA, 'return=minimal'),
          },
        );
        await expectPermissionDenied(deleteInvitationB);

        const invitationBAfter = await adminGetRows(
          `Invitaciones?Id=eq.${encodeURIComponent(fixture.invitationB.id)}&select=Id,EquipoId,Email,Estado`,
          z.array(InvitacionRowSchema),
        );
        expect(invitationBAfter).toEqual([
          {
            Id: fixture.invitationB.id,
            EquipoId: fixture.teamB.id,
            Email: fixture.invitationB.email,
            Estado: 'PENDIENTE',
          },
        ]);
      });

      it('B tampoco puede insertar, actualizar ni eliminar datos del Equipo A por PostgREST', async () => {
        const updateUserA = await fetch(
          `${supabaseUrl}/rest/v1/Usuarios?Id=eq.${encodeURIComponent(fixture.userA.id)}`,
          {
            method: 'PATCH',
            headers: userHeaders(fixture.tokenB, 'return=representation'),
            body: JSON.stringify({ Nombre: 'Ana Hackeada' }),
          },
        );
        expect(updateUserA.status).toBe(200);
        const updatedUsers = z.array(z.object({ Id: z.uuid() })).parse(await updateUserA.json());
        expect(updatedUsers).toEqual([]);

        const deniedWrites: readonly {
          readonly method: string;
          readonly path: string;
          readonly body?: unknown;
        }[] = [
          {
            method: 'POST',
            path: 'Equipos',
            body: { Nombre: 'Equipo Intruso', CreadoPor: fixture.userB.id },
          },
          {
            method: 'PATCH',
            path: `Equipos?Id=eq.${encodeURIComponent(fixture.teamA.id)}`,
            body: { Nombre: 'Equipo Hackeado' },
          },
          {
            method: 'DELETE',
            path: `Equipos?Id=eq.${encodeURIComponent(fixture.teamA.id)}`,
          },
          {
            method: 'POST',
            path: 'IntegrantesEquipo',
            body: {
              EquipoId: fixture.teamA.id,
              UsuarioId: fixture.userB.id,
              Rol: 'ADMIN',
              Estado: 'ACTIVO',
            },
          },
          {
            method: 'PATCH',
            path: `IntegrantesEquipo?EquipoId=eq.${encodeURIComponent(fixture.teamA.id)}&UsuarioId=eq.${encodeURIComponent(fixture.memberA.id)}`,
            body: { Rol: 'ADMIN' },
          },
          {
            method: 'DELETE',
            path: `IntegrantesEquipo?EquipoId=eq.${encodeURIComponent(fixture.teamA.id)}&UsuarioId=eq.${encodeURIComponent(fixture.memberA.id)}`,
          },
          {
            method: 'POST',
            path: 'Invitaciones',
            body: {
              EquipoId: fixture.teamA.id,
              Email: `intruso-b-${fixture.suffix}@example.com`,
              InvitadoPor: fixture.userB.id,
              TokenHash: 'd'.repeat(64),
              Estado: 'PENDIENTE',
              FechaExpiracion: new Date(Date.now() + 86_400_000).toISOString(),
            },
          },
          {
            method: 'PATCH',
            path: `Invitaciones?Id=eq.${encodeURIComponent(fixture.invitationA.id)}`,
            body: { Estado: 'CANCELADA' },
          },
          {
            method: 'DELETE',
            path: `Invitaciones?Id=eq.${encodeURIComponent(fixture.invitationA.id)}`,
          },
        ];

        for (const write of deniedWrites) {
          const response = await fetch(`${supabaseUrl}/rest/v1/${write.path}`, {
            method: write.method,
            headers: userHeaders(fixture.tokenB, 'return=minimal'),
            ...(write.body === undefined ? {} : { body: JSON.stringify(write.body) }),
          });
          await expectPermissionDenied(response);
        }

        const userAAfter = await adminGetRows(
          `Usuarios?Id=eq.${encodeURIComponent(fixture.userA.id)}&select=Id,Nombre,Email`,
          z.array(UsuarioRowSchema),
        );
        expect(userAAfter).toEqual([
          { Id: fixture.userA.id, Nombre: fixture.userA.name, Email: fixture.userA.email },
        ]);
        const teamAAfter = await adminGetRows(
          `Equipos?Id=eq.${encodeURIComponent(fixture.teamA.id)}&select=Id,Nombre,Estado`,
          z.array(EquipoRowSchema),
        );
        expect(teamAAfter).toEqual([
          { Id: fixture.teamA.id, Nombre: fixture.teamA.name, Estado: 'ACTIVO' },
        ]);
        const membersAAfter = await adminGetRows(
          `IntegrantesEquipo?EquipoId=eq.${encodeURIComponent(fixture.teamA.id)}&select=EquipoId,UsuarioId,Rol,Estado`,
          z.array(IntegranteRowSchema),
        );
        expect(
          membersAAfter
            .map((row) => ({ UsuarioId: row.UsuarioId, Rol: row.Rol, Estado: row.Estado }))
            .sort((left, right) => left.UsuarioId.localeCompare(right.UsuarioId)),
        ).toEqual(
          [
            { UsuarioId: fixture.userA.id, Rol: 'ADMIN', Estado: 'ACTIVO' },
            { UsuarioId: fixture.memberA.id, Rol: 'INTEGRANTE', Estado: 'ACTIVO' },
          ].sort((left, right) => left.UsuarioId.localeCompare(right.UsuarioId)),
        );
        const invitationAAfter = await adminGetRows(
          `Invitaciones?Id=eq.${encodeURIComponent(fixture.invitationA.id)}&select=Id,EquipoId,Email,Estado`,
          z.array(InvitacionRowSchema),
        );
        expect(invitationAAfter).toEqual([
          {
            Id: fixture.invitationA.id,
            EquipoId: fixture.teamA.id,
            Email: fixture.invitationA.email,
            Estado: 'PENDIENTE',
          },
        ]);
      });
    });

    describe('aislamiento entre equipos en rutas de la API y RPC directas', () => {
      interface IsolationTarget {
        readonly teamId: string;
        readonly teamName: string;
        readonly invitationId: string;
        readonly invitationToken: string;
        readonly invitationEmail: string;
        readonly memberId: string;
        readonly memberEmail: string;
        readonly memberName: string;
      }

      const assertOutsiderIsolation = async (
        actor: { readonly user: TestUser; readonly token: string; readonly teamId: string },
        target: IsolationTarget,
      ): Promise<void> => {
        const meResponse = await requestApi(app, '/api/v1/me', { token: actor.token });
        expect(meResponse.status).toBe(200);
        const me = MeResponseSchema.parse(await meResponse.json());
        expect(me.id).toBe(actor.user.id);
        expect(JSON.stringify(me)).not.toContain(target.memberEmail);
        expect(JSON.stringify(me)).not.toContain(target.memberName);

        const myTeamsResponse = await requestApi(app, '/api/v1/me/teams', { token: actor.token });
        expect(myTeamsResponse.status).toBe(200);
        const myTeams = TeamListResponseSchema.parse(await myTeamsResponse.json());
        expect(myTeams.map((team) => team.id)).toContain(actor.teamId);
        expect(myTeams.map((team) => team.id)).not.toContain(target.teamId);

        const blockedRoutes: readonly {
          readonly method: string;
          readonly path: string;
          readonly body?: unknown;
        }[] = [
          { method: 'GET', path: `/api/v1/teams/${target.teamId}/members` },
          {
            method: 'PATCH',
            path: `/api/v1/teams/${target.teamId}`,
            body: { name: 'Equipo Secuestrado' },
          },
          {
            method: 'PATCH',
            path: `/api/v1/teams/${target.teamId}`,
            body: { status: 'CERRADO', name: target.teamName },
          },
          {
            method: 'POST',
            path: `/api/v1/teams/${target.teamId}/invitations`,
            body: { email: `intruso-${fixture.suffix}@example.com` },
          },
          { method: 'GET', path: `/api/v1/teams/${target.teamId}/invitations` },
          {
            method: 'DELETE',
            path: `/api/v1/teams/${target.teamId}/invitations/${target.invitationId}`,
          },
          {
            method: 'PATCH',
            path: `/api/v1/teams/${target.teamId}/members/${target.memberId}`,
            body: { role: 'ADMIN' },
          },
          {
            method: 'DELETE',
            path: `/api/v1/teams/${target.teamId}/members/${target.memberId}`,
          },
        ];

        for (const route of blockedRoutes) {
          const response = await requestApi(app, route.path, {
            method: route.method,
            token: actor.token,
            ...(route.body === undefined ? {} : { body: route.body }),
          });
          const problem = await expectProblem(response, 404, 'equipo_no_encontrado');
          expect(JSON.stringify(problem)).not.toContain(target.memberEmail);
          expect(JSON.stringify(problem)).not.toContain(target.memberName);
        }

        const acceptResponse = await requestApi(
          app,
          `/api/v1/invitations/${target.invitationToken}/accept`,
          { method: 'POST', token: actor.token },
        );
        const acceptProblem = await expectProblem(acceptResponse, 403, 'correo_no_coincide');
        expect(JSON.stringify(acceptProblem)).not.toContain(target.invitationEmail);

        const rejectResponse = await requestApi(
          app,
          `/api/v1/invitations/${target.invitationToken}/reject`,
          { method: 'POST', token: actor.token },
        );
        const rejectProblem = await expectProblem(rejectResponse, 403, 'correo_no_coincide');
        expect(JSON.stringify(rejectProblem)).not.toContain(target.invitationEmail);

        const expira = new Date(Date.now() + 86_400_000).toISOString();
        const blockedRpcs: readonly {
          readonly fn: string;
          readonly args: Record<string, unknown>;
        }[] = [
          {
            fn: 'renombrar_equipo',
            args: { equipo: target.teamId, nombre: 'Equipo Secuestrado' },
          },
          {
            fn: 'cerrar_equipo',
            args: { equipo: target.teamId, confirmacion: target.teamName },
          },
          {
            fn: 'crear_invitacion',
            args: {
              equipo: target.teamId,
              email: `intruso-${fixture.suffix}@example.com`,
              token_hash: 'f'.repeat(64),
              expira,
            },
          },
          {
            fn: 'cancelar_invitacion',
            args: { equipo: target.teamId, invitacion: target.invitationId },
          },
          {
            fn: 'cambiar_rol',
            args: { equipo: target.teamId, usuario: target.memberId, rol: 'ADMIN' },
          },
          {
            fn: 'retirar_integrante',
            args: { equipo: target.teamId, usuario: target.memberId },
          },
          { fn: 'abandonar_equipo', args: { equipo: target.teamId } },
        ];

        for (const blockedRpc of blockedRpcs) {
          await expectRpcError(
            callRpc(blockedRpc.fn, blockedRpc.args, actor.token),
            'equipo_no_encontrado',
          );
        }

        const targetTokenHash = await hashInvitationToken(target.invitationToken);
        await expectRpcError(
          callRpc('aceptar_invitacion', { token_hash: targetTokenHash }, actor.token),
          'correo_no_coincide',
        );
        await expectRpcError(
          callRpc('rechazar_invitacion', { token_hash: targetTokenHash }, actor.token),
          'correo_no_coincide',
        );

        const targetTeamAfter = await adminGetRows(
          `Equipos?Id=eq.${encodeURIComponent(target.teamId)}&select=Id,Nombre,Estado`,
          z.array(EquipoRowSchema),
        );
        expect(targetTeamAfter).toEqual([
          { Id: target.teamId, Nombre: target.teamName, Estado: 'ACTIVO' },
        ]);

        const targetInvitationsAfter = await adminGetRows(
          `Invitaciones?EquipoId=eq.${encodeURIComponent(target.teamId)}&select=Id,EquipoId,Email,Estado`,
          z.array(InvitacionRowSchema),
        );
        expect(targetInvitationsAfter).toContainEqual({
          Id: target.invitationId,
          EquipoId: target.teamId,
          Email: target.invitationEmail,
          Estado: 'PENDIENTE',
        });
        expect(
          targetInvitationsAfter.some(
            (invitation) => invitation.Email === `intruso-${fixture.suffix}@example.com`,
          ),
        ).toBe(false);

        const targetMembersAfter = await adminGetRows(
          `IntegrantesEquipo?EquipoId=eq.${encodeURIComponent(target.teamId)}&select=EquipoId,UsuarioId,Rol,Estado`,
          z.array(IntegranteRowSchema),
        );
        expect(
          targetMembersAfter.find((member) => member.UsuarioId === target.memberId),
        ).toMatchObject({ Rol: 'INTEGRANTE', Estado: 'ACTIVO' });
        expect(targetMembersAfter.some((member) => member.UsuarioId === actor.user.id)).toBe(false);
      };

      it('A no puede leer ni modificar datos del Equipo B por ninguna ruta ni RPC', async () => {
        await assertOutsiderIsolation(
          { user: fixture.userA, token: fixture.tokenA, teamId: fixture.teamA.id },
          {
            teamId: fixture.teamB.id,
            teamName: fixture.teamB.name,
            invitationId: fixture.invitationB.id,
            invitationToken: fixture.invitationB.rawToken,
            invitationEmail: fixture.invitationB.email,
            memberId: fixture.memberB.id,
            memberEmail: fixture.memberB.email,
            memberName: fixture.memberB.name,
          },
        );
      });

      it('B no puede leer ni modificar datos del Equipo A por ninguna ruta ni RPC', async () => {
        await assertOutsiderIsolation(
          { user: fixture.userB, token: fixture.tokenB, teamId: fixture.teamB.id },
          {
            teamId: fixture.teamA.id,
            teamName: fixture.teamA.name,
            invitationId: fixture.invitationA.id,
            invitationToken: fixture.invitationA.rawToken,
            invitationEmail: fixture.invitationA.email,
            memberId: fixture.memberA.id,
            memberEmail: fixture.memberA.email,
            memberName: fixture.memberA.name,
          },
        );
      });
    });

    describe('un integrante no administrador no puede ejecutar operaciones de administración', () => {
      it('todas las rutas de administración responden 403 no_autorizado sin modificar el equipo', async () => {
        const blockedRoutes: readonly {
          readonly method: string;
          readonly path: string;
          readonly body?: unknown;
        }[] = [
          {
            method: 'PATCH',
            path: `/api/v1/teams/${fixture.teamA.id}`,
            body: { name: 'Equipo Secuestrado' },
          },
          {
            method: 'PATCH',
            path: `/api/v1/teams/${fixture.teamA.id}`,
            body: { status: 'CERRADO', name: fixture.teamA.name },
          },
          {
            method: 'POST',
            path: `/api/v1/teams/${fixture.teamA.id}/invitations`,
            body: { email: `intruso-${fixture.suffix}@example.com` },
          },
          { method: 'GET', path: `/api/v1/teams/${fixture.teamA.id}/invitations` },
          {
            method: 'DELETE',
            path: `/api/v1/teams/${fixture.teamA.id}/invitations/${fixture.invitationA.id}`,
          },
          {
            method: 'PATCH',
            path: `/api/v1/teams/${fixture.teamA.id}/members/${fixture.memberA.id}`,
            body: { role: 'ADMIN' },
          },
          {
            method: 'DELETE',
            path: `/api/v1/teams/${fixture.teamA.id}/members/${fixture.userA.id}`,
          },
        ];

        for (const route of blockedRoutes) {
          const response = await requestApi(app, route.path, {
            method: route.method,
            token: fixture.tokenMemberA,
            ...(route.body === undefined ? {} : { body: route.body }),
          });
          await expectProblem(response, 403, 'no_autorizado');
        }

        const teamAfter = await adminGetRows(
          `Equipos?Id=eq.${encodeURIComponent(fixture.teamA.id)}&select=Id,Nombre,Estado`,
          z.array(EquipoRowSchema),
        );
        expect(teamAfter).toEqual([
          { Id: fixture.teamA.id, Nombre: fixture.teamA.name, Estado: 'ACTIVO' },
        ]);
        const invitationAfter = await adminGetRows(
          `Invitaciones?Id=eq.${encodeURIComponent(fixture.invitationA.id)}&select=Id,Estado`,
          z.array(z.object({ Id: z.uuid(), Estado: z.string() })),
        );
        expect(invitationAfter).toEqual([{ Id: fixture.invitationA.id, Estado: 'PENDIENTE' }]);
        const membersAfter = await adminGetRows(
          `IntegrantesEquipo?EquipoId=eq.${encodeURIComponent(fixture.teamA.id)}&select=EquipoId,UsuarioId,Rol,Estado`,
          z.array(IntegranteRowSchema),
        );
        expect(
          membersAfter.find((member) => member.UsuarioId === fixture.memberA.id),
        ).toMatchObject({
          Rol: 'INTEGRANTE',
          Estado: 'ACTIVO',
        });
        expect(membersAfter.find((member) => member.UsuarioId === fixture.userA.id)).toMatchObject({
          Rol: 'ADMIN',
          Estado: 'ACTIVO',
        });
      });

      it('las seis funciones de administración fallan directamente por PostgREST con no_autorizado', async () => {
        const expira = new Date(Date.now() + 86_400_000).toISOString();
        const calls: readonly { readonly fn: string; readonly args: Record<string, unknown> }[] = [
          {
            fn: 'renombrar_equipo',
            args: { equipo: fixture.teamA.id, nombre: 'Equipo Secuestrado' },
          },
          {
            fn: 'cerrar_equipo',
            args: { equipo: fixture.teamA.id, confirmacion: fixture.teamA.name },
          },
          {
            fn: 'crear_invitacion',
            args: {
              equipo: fixture.teamA.id,
              email: `intruso-${fixture.suffix}@example.com`,
              token_hash: 'e'.repeat(64),
              expira,
            },
          },
          {
            fn: 'cancelar_invitacion',
            args: { equipo: fixture.teamA.id, invitacion: fixture.invitationA.id },
          },
          {
            fn: 'cambiar_rol',
            args: { equipo: fixture.teamA.id, usuario: fixture.memberA.id, rol: 'ADMIN' },
          },
          {
            fn: 'retirar_integrante',
            args: { equipo: fixture.teamA.id, usuario: fixture.userA.id },
          },
        ];

        for (const call of calls) {
          await expectRpcError(callRpc(call.fn, call.args, fixture.tokenMemberA), 'no_autorizado');
        }

        const teamAfter = await adminGetRows(
          `Equipos?Id=eq.${encodeURIComponent(fixture.teamA.id)}&select=Id,Nombre,Estado`,
          z.array(EquipoRowSchema),
        );
        expect(teamAfter).toEqual([
          { Id: fixture.teamA.id, Nombre: fixture.teamA.name, Estado: 'ACTIVO' },
        ]);
        const invitationAfter = await adminGetRows(
          `Invitaciones?Id=eq.${encodeURIComponent(fixture.invitationA.id)}&select=Id,Estado`,
          z.array(z.object({ Id: z.uuid(), Estado: z.string() })),
        );
        expect(invitationAfter).toEqual([{ Id: fixture.invitationA.id, Estado: 'PENDIENTE' }]);
      });
    });

    describe('anon sin sesión', () => {
      it('no puede leer ninguna tabla', async () => {
        for (const table of ['Usuarios', 'Equipos', 'IntegrantesEquipo', 'Invitaciones']) {
          const response = await fetch(`${supabaseUrl}/rest/v1/${table}?select=*`, {
            headers: { apikey: anonKey, Accept: 'application/json' },
          });
          expect(response.status).toBe(401);
          const error = PostgrestErrorSchema.parse(await response.json());
          expect(error.message).toBe(`permission denied for table ${table}`);
        }
      });

      it('no puede llamar a ninguna RPC salvo consultar_invitacion', async () => {
        const expira = new Date(Date.now() + 86_400_000).toISOString();
        const restrictedCalls: readonly {
          readonly fn: string;
          readonly args: Record<string, unknown>;
        }[] = [
          { fn: 'crear_equipo', args: { nombre: 'Equipo Anónimo' } },
          {
            fn: 'renombrar_equipo',
            args: { equipo: fixture.teamA.id, nombre: 'Equipo Anónimo' },
          },
          {
            fn: 'cerrar_equipo',
            args: { equipo: fixture.teamA.id, confirmacion: fixture.teamA.name },
          },
          {
            fn: 'crear_invitacion',
            args: {
              equipo: fixture.teamA.id,
              email: `anon-${fixture.suffix}@example.com`,
              token_hash: 'e'.repeat(64),
              expira,
            },
          },
          {
            fn: 'cancelar_invitacion',
            args: { equipo: fixture.teamA.id, invitacion: fixture.invitationA.id },
          },
          { fn: 'aceptar_invitacion', args: { token_hash: 'a'.repeat(64) } },
          { fn: 'rechazar_invitacion', args: { token_hash: 'a'.repeat(64) } },
          {
            fn: 'cambiar_rol',
            args: { equipo: fixture.teamA.id, usuario: fixture.memberA.id, rol: 'ADMIN' },
          },
          {
            fn: 'retirar_integrante',
            args: { equipo: fixture.teamA.id, usuario: fixture.memberA.id },
          },
          { fn: 'abandonar_equipo', args: { equipo: fixture.teamA.id } },
        ];

        for (const restricted of restrictedCalls) {
          const response = await callRpc(restricted.fn, restricted.args, null);
          expect(response.status).toBe(401);
          const error = PostgrestErrorSchema.parse(await response.json());
          expect(error.message).toBe(`permission denied for function ${restricted.fn}`);
        }

        const tokenHash = await hashInvitationToken(fixture.invitationA.rawToken);
        const publicResponse = await callRpc(
          'consultar_invitacion',
          { token_hash: tokenHash },
          null,
        );
        expect(publicResponse.status).toBe(200);
        const publicBody = z
          .object({
            Equipo: z.string(),
            Invitador: z.string(),
            EmailEnmascarado: z.string(),
            Estado: z.string(),
          })
          .parse(await publicResponse.json());
        expect(publicBody).toEqual({
          Equipo: fixture.teamA.name,
          Invitador: fixture.userA.name,
          EmailEnmascarado: `${fixture.invitationA.email[0]}***@${fixture.invitationA.email.split('@')[1]}`,
          Estado: 'PENDIENTE',
        });
        expect(JSON.stringify(publicBody)).not.toContain(fixture.invitationA.rawToken);
        expect(JSON.stringify(publicBody)).not.toContain(fixture.invitationA.email);
      });
    });

    describe('JWT alterado, de otro proyecto, expirado o sin sub', () => {
      it('responde 401 problem+json en todas las rutas protegidas sin modificar datos', async () => {
        const protectedRoutes: readonly {
          readonly method: string;
          readonly path: string;
          readonly body?: unknown;
        }[] = [
          { method: 'GET', path: '/api/v1/me' },
          { method: 'GET', path: '/api/v1/me/teams' },
          { method: 'POST', path: '/api/v1/teams', body: { name: 'Equipo Ataque' } },
          {
            method: 'PATCH',
            path: `/api/v1/teams/${fixture.teamA.id}`,
            body: { name: 'Equipo Ataque' },
          },
          { method: 'GET', path: `/api/v1/teams/${fixture.teamA.id}/members` },
          {
            method: 'PATCH',
            path: `/api/v1/teams/${fixture.teamA.id}/members/${fixture.memberA.id}`,
            body: { role: 'ADMIN' },
          },
          {
            method: 'DELETE',
            path: `/api/v1/teams/${fixture.teamA.id}/members/${fixture.memberA.id}`,
          },
          {
            method: 'POST',
            path: `/api/v1/teams/${fixture.teamA.id}/invitations`,
            body: { email: `ataque-${fixture.suffix}@example.com` },
          },
          { method: 'GET', path: `/api/v1/teams/${fixture.teamA.id}/invitations` },
          {
            method: 'DELETE',
            path: `/api/v1/teams/${fixture.teamA.id}/invitations/${fixture.invitationA.id}`,
          },
          { method: 'POST', path: `/api/v1/invitations/${'Z'.repeat(43)}/accept` },
          { method: 'POST', path: `/api/v1/invitations/${'Z'.repeat(43)}/reject` },
        ];
        const invalidCases: readonly [string, string][] = [
          ['alterado', invalidTokens.altered],
          ['de otro proyecto', invalidTokens.otherProject],
          ['expirado', invalidTokens.expired],
          ['sin sub', invalidTokens.missingSub],
          ['malformado', invalidTokens.malformed],
        ];

        for (const [name, token] of invalidCases) {
          for (const route of protectedRoutes) {
            const response = await requestApi(app, route.path, {
              method: route.method,
              token,
              ...(route.body === undefined ? {} : { body: route.body }),
            });
            expect(response.status, `${name}: ${route.method} ${route.path}`).toBe(401);
            expect(response.headers.get('content-type')).toContain('application/problem+json');
            const problem = ProblemDetailsSchema.parse(await response.json());
            expect(['token_invalido', 'token_expirado']).toContain(problem.code);
            expect(JSON.stringify(problem)).not.toContain(token);
          }
        }

        const teamAfter = await adminGetRows(
          `Equipos?Id=eq.${encodeURIComponent(fixture.teamA.id)}&select=Id,Nombre,Estado`,
          z.array(EquipoRowSchema),
        );
        expect(teamAfter).toEqual([
          { Id: fixture.teamA.id, Nombre: fixture.teamA.name, Estado: 'ACTIVO' },
        ]);
        const invitationAfter = await adminGetRows(
          `Invitaciones?Id=eq.${encodeURIComponent(fixture.invitationA.id)}&select=Id,Estado`,
          z.array(z.object({ Id: z.uuid(), Estado: z.string() })),
        );
        expect(invitationAfter).toEqual([{ Id: fixture.invitationA.id, Estado: 'PENDIENTE' }]);
      }, 30_000);
    });

    describe('logs del Worker sin JWT ni tokens de invitación', () => {
      it('no registra JWT ni tokens en los flujos autenticados, públicos y de invitación', async () => {
        const consoleInfo = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);

        try {
          for (const token of [
            invalidTokens.altered,
            invalidTokens.otherProject,
            invalidTokens.expired,
            invalidTokens.missingSub,
            invalidTokens.malformed,
          ]) {
            const invalidResponse = await requestApi(app, '/api/v1/me', { token });
            expect(invalidResponse.status).toBe(401);
            await invalidResponse.text();
          }

          const meResponse = await requestApi(app, '/api/v1/me', { token: fixture.tokenA });
          expect(meResponse.status).toBe(200);
          await meResponse.text();

          const myTeamsResponse = await requestApi(app, '/api/v1/me/teams', {
            token: fixture.tokenA,
          });
          expect(myTeamsResponse.status).toBe(200);
          await myTeamsResponse.text();

          const logAdmin = await createTestUser('logs-admin');
          const logAdminToken = await signInTestUser(logAdmin.email);
          const logInviteeAccept = await createTestUser('logs-acepta');
          const logInviteeAcceptToken = await signInTestUser(logInviteeAccept.email);
          const logInviteeReject = await createTestUser('logs-rechaza');
          const logInviteeRejectToken = await signInTestUser(logInviteeReject.email);

          const logTeam = await createTeamViaApi(app, logAdminToken, 'Equipo Logs');
          const invitationAccept = await createInvitationViaApi(
            app,
            logAdminToken,
            logTeam.id,
            logInviteeAccept.email,
          );
          const invitationReject = await createInvitationViaApi(
            app,
            logAdminToken,
            logTeam.id,
            logInviteeReject.email,
          );

          const publicResponse = await requestApi(
            app,
            `/api/v1/invitations/${invitationAccept.rawToken}`,
          );
          expect(publicResponse.status).toBe(200);
          const publicBody = PublicInvitationSchema.parse(await publicResponse.json());
          expect(publicBody.status).toBe('PENDIENTE');
          expect(JSON.stringify(publicBody)).not.toContain(invitationAccept.rawToken);

          const nonexistentToken = 'Q'.repeat(43);
          const nonexistentResponse = await requestApi(
            app,
            `/api/v1/invitations/${nonexistentToken}`,
          );
          const nonexistentProblem = await expectProblem(
            nonexistentResponse,
            404,
            'invitacion_no_encontrada',
          );
          expect(nonexistentProblem.instance).toBe('/api/v1/invitations/{token}');
          expect(JSON.stringify(nonexistentProblem)).not.toContain(nonexistentToken);

          const acceptResponse = await requestApi(
            app,
            `/api/v1/invitations/${invitationAccept.rawToken}/accept`,
            { method: 'POST', token: logInviteeAcceptToken },
          );
          expect(acceptResponse.status).toBe(200);
          expect(JSON.stringify(await acceptResponse.json())).not.toContain(
            invitationAccept.rawToken,
          );

          const rejectResponse = await requestApi(
            app,
            `/api/v1/invitations/${invitationReject.rawToken}/reject`,
            { method: 'POST', token: logInviteeRejectToken },
          );
          expect(rejectResponse.status).toBe(200);
          expect(JSON.stringify(await rejectResponse.json())).not.toContain(
            invitationReject.rawToken,
          );

          const logs = JSON.stringify([
            ...consoleInfo.mock.calls,
            ...consoleError.mock.calls,
            ...consoleWarn.mock.calls,
            ...consoleLog.mock.calls,
          ]);
          expect(logs).toContain('http.request');
          expect(logs).toContain('auth.verify');

          const secrets: readonly string[] = [
            fixture.tokenA,
            logAdminToken,
            logInviteeAcceptToken,
            logInviteeRejectToken,
            invalidTokens.altered,
            invalidTokens.otherProject,
            invalidTokens.expired,
            invalidTokens.missingSub,
            invalidTokens.malformed,
            invitationAccept.rawToken,
            invitationReject.rawToken,
            invitationAccept.link,
            invitationReject.link,
            nonexistentToken,
          ];
          for (const secret of secrets) {
            expect(logs).not.toContain(secret);
          }
        } finally {
          consoleInfo.mockRestore();
          consoleError.mockRestore();
          consoleWarn.mockRestore();
          consoleLog.mockRestore();
        }
      }, 30_000);
    });
  },
);
