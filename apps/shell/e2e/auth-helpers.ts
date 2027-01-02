import type { Page, Request, Route } from '@playwright/test';

export const AUTH_SESSION_KEY = 'finteam.auth.session';
export const AUTH_PKCE_KEY = 'finteam.auth.pkceVerifier';
export const AUTH_RETURN_URL_KEY = 'finteam.auth.returnUrl';
export const ACTIVE_TEAM_KEY = 'finteam.equipoActivo';

export const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'apikey,authorization,content-type,x-client-info',
  'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
} as const;

export interface TestSessionOptions {
  readonly accessToken?: string;
  readonly refreshToken?: string;
  readonly expiresAt?: number;
  readonly user?: {
    readonly id?: string;
    readonly email?: string;
    readonly name?: string;
    readonly avatarUrl?: string | null;
  };
  readonly extraStorage?: Record<string, string>;
}

export function buildTestSession(options: TestSessionOptions = {}): Record<string, unknown> {
  return {
    accessToken: options.accessToken ?? 'e2e-access-token',
    refreshToken: options.refreshToken ?? 'e2e-refresh-token',
    expiresAt: options.expiresAt ?? Date.now() + 3_600_000,
    user: {
      id: options.user?.id ?? 'user-e2e-1',
      email: options.user?.email ?? 'ana@example.com',
      name: options.user?.name ?? 'Ana Prueba',
      avatarUrl: options.user?.avatarUrl ?? null,
    },
  };
}

export async function seedAuthenticatedSession(
  page: Page,
  options: TestSessionOptions = {},
): Promise<void> {
  const session = buildTestSession(options);
  const extraStorage = options.extraStorage ?? {};

  await page.addInitScript(
    ({ sessionKey, sessionValue, extra }) => {
      if (!sessionStorage.getItem('__ft_e2e_auth_seeded')) {
        localStorage.setItem(sessionKey, sessionValue);
        for (const [key, value] of Object.entries(extra)) {
          localStorage.setItem(key, value);
        }
        sessionStorage.setItem('__ft_e2e_auth_seeded', '1');
      }
    },
    {
      sessionKey: AUTH_SESSION_KEY,
      sessionValue: JSON.stringify(session),
      extra: extraStorage,
    },
  );
}

export async function routeTestRuntimeConfig(page: Page): Promise<void> {
  await page.route('**/config.json', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'no-store' },
      body: JSON.stringify({
        FT_API_BASE_URL: 'http://127.0.0.1:8787/api/v1',
        FT_REMOTE_DASHBOARD_URL: 'http://127.0.0.1:4201',
        FT_REMOTE_MOVIMIENTOS_URL: 'http://127.0.0.1:4202',
        FT_REMOTE_EQUIPO_URL: 'http://127.0.0.1:4203',
        FT_SUPABASE_URL: 'http://127.0.0.1:54321',
        FT_SUPABASE_ANON_KEY: 'e2e-anon-key',
      }),
    });
  });
}

type TokenHandler = (
  route: Route,
  body: Record<string, unknown> | null,
  request: Request,
) => Promise<void>;

export async function routeSupabaseToken(page: Page, handler: TokenHandler): Promise<void> {
  await page.route('**/auth/v1/token**', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }

    let parsed: unknown = undefined;
    try {
      parsed = request.postDataJSON();
    } catch {
      // El cuerpo no era JSON; se trata como vacío.
    }
    const body =
      typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
    await handler(route, body, request);
  });
}

export function tokenResponsePayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    access_token: 'e2e-access-token',
    refresh_token: 'e2e-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    user: {
      id: 'user-e2e-1',
      email: 'ana@example.com',
      user_metadata: {
        full_name: 'Ana Prueba',
        avatar_url: 'https://example.com/ana.png',
      },
    },
    ...overrides,
  };
}

export async function fulfillJson(route: Route, body: unknown, status = 200): Promise<void> {
  await route.fulfill({
    status,
    headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export const DEFAULT_TEST_TEAM = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Hogar',
  status: 'ACTIVO',
  role: 'ADMIN',
} as const;

export const DEFAULT_TEST_MEMBERS = [
  {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: 'Ana Admin',
    email: 'ana@example.com',
    avatar: 'https://example.com/ana.png',
    role: 'ADMIN',
    joinedAt: '2026-12-27T10:00:00.000Z',
  },
  {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    name: 'Beto Integrante',
    email: 'beto@example.com',
    avatar: null,
    role: 'INTEGRANTE',
    joinedAt: '2026-12-27T11:00:00.000Z',
  },
] as const;

type TeamHandler = (
  route: Route,
  body: Record<string, unknown> | null,
  request: Request,
) => Promise<void>;

type MembersOption =
  readonly Record<string, unknown>[] | ((teamId: string) => readonly Record<string, unknown>[]);

export interface TeamsApiOptions {
  readonly teams?: Record<string, unknown>[];
  readonly me?: Record<string, unknown>;
  readonly onCreate?: TeamHandler;
  readonly onUpdate?: TeamHandler;
  readonly members?: MembersOption;
  readonly invitations?: MembersOption;
}

export async function routeTeamsApi(page: Page, options: TeamsApiOptions = {}): Promise<void> {
  const teams = options.teams ?? [{ ...DEFAULT_TEST_TEAM }];
  const me = options.me ?? {
    id: DEFAULT_TEST_MEMBERS[0].id,
    name: DEFAULT_TEST_MEMBERS[0].name,
    email: DEFAULT_TEST_MEMBERS[0].email,
    avatar: DEFAULT_TEST_MEMBERS[0].avatar,
  };

  await page.route('**/api/v1/me', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    await fulfillJson(route, me);
  });

  await page.route('**/api/v1/me/teams', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    await fulfillJson(route, teams);
  });

  await page.route('**/api/v1/teams/*/members', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const url = new URL(route.request().url());
    const match = /\/api\/v1\/teams\/([^/]+)\/members$/.exec(url.pathname);
    const teamId = match?.[1] ? decodeURIComponent(match[1]) : '';
    const members =
      typeof options.members === 'function'
        ? options.members(teamId)
        : (options.members ?? DEFAULT_TEST_MEMBERS);
    await fulfillJson(route, members);
  });

  await page.route('**/api/v1/teams/*/invitations', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }
    const url = new URL(route.request().url());
    const match = /\/api\/v1\/teams\/([^/]+)\/invitations$/.exec(url.pathname);
    const teamId = match?.[1] ? decodeURIComponent(match[1]) : '';
    const invitations =
      typeof options.invitations === 'function'
        ? options.invitations(teamId)
        : (options.invitations ?? []);
    await fulfillJson(route, invitations);
  });

  await page.route('**/api/v1/teams', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }

    if (options.onCreate) {
      let parsed: unknown = undefined;
      try {
        parsed = request.postDataJSON();
      } catch {
        // El cuerpo no era JSON; se trata como vacío.
      }
      const body =
        typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
      await options.onCreate(route, body, request);
      return;
    }

    await fulfillJson(
      route,
      {
        id: '22222222-2222-4222-8222-222222222222',
        name: 'Hogar',
        status: 'ACTIVO',
        role: 'ADMIN',
      },
      201,
    );
  });

  await page.route('**/api/v1/teams/*', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: CORS_HEADERS });
      return;
    }

    let parsed: unknown = undefined;
    try {
      parsed = request.postDataJSON();
    } catch {
      // El cuerpo no era JSON; se trata como vacío.
    }
    const body =
      typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;

    if (options.onUpdate) {
      await options.onUpdate(route, body, request);
      return;
    }

    const url = new URL(request.url());
    const match = /\/api\/v1\/teams\/([^/]+)$/.exec(url.pathname);
    const teamId = match?.[1] ? decodeURIComponent(match[1]) : '';
    const current = (options.teams ?? [{ ...DEFAULT_TEST_TEAM }]).find(
      (team) => team['id'] === teamId,
    );
    await fulfillJson(route, {
      ...(current ?? DEFAULT_TEST_TEAM),
      id: teamId,
      name: typeof body?.['name'] === 'string' ? body['name'] : (current?.['name'] ?? 'Hogar'),
      status: body?.['status'] === 'CERRADO' ? 'CERRADO' : 'ACTIVO',
    });
  });
}
