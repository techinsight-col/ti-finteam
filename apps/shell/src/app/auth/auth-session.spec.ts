import {
  AUTH_ERROR_MESSAGES,
  AUTH_STORAGE_KEYS,
  base64UrlEncode,
  createCodeChallenge,
  isCancelledAuthError,
  isSessionExpiring,
  parseAuthCallback,
  parseAuthUser,
  parseStoredSession,
  parseTokenResponse,
  sanitizeReturnUrl,
  type AuthSession,
} from './auth-session';

const user = {
  id: 'user-1',
  email: 'ana@example.com',
  name: 'Ana Prueba',
  avatarUrl: 'https://example.com/ana.png',
} as const;

const session: AuthSession = {
  accessToken: 'access-token',
  refreshToken: 'refresh-token',
  expiresAt: 1_800_000_000_000,
  user,
};

describe('auth-session', () => {
  it('expone las claves de almacenamiento estables para sesión y equipo activo', () => {
    expect(AUTH_STORAGE_KEYS).toEqual({
      session: 'finteam.auth.session',
      pkceVerifier: 'finteam.auth.pkceVerifier',
      returnUrl: 'finteam.auth.returnUrl',
      activeTeam: 'finteam.equipoActivo',
    });
    expect(AUTH_ERROR_MESSAGES.expired).toContain('sesión expiró');
  });

  it('interpreta el callback de autorización con código, error o vacío', () => {
    expect(parseAuthCallback('http://localhost:4200/?code=abc-123')).toEqual({
      kind: 'code',
      code: 'abc-123',
    });
    expect(
      parseAuthCallback('http://localhost:4200/?error=access_denied&error_code=oauth_cancelled'),
    ).toEqual({
      kind: 'error',
      error: 'access_denied',
      errorCode: 'oauth_cancelled',
    });
    expect(
      parseAuthCallback('http://localhost:4200/#error=server_error&error_code=unexpected_failure'),
    ).toEqual({
      kind: 'error',
      error: 'server_error',
      errorCode: 'unexpected_failure',
    });
    expect(parseAuthCallback('http://localhost:4200/login')).toEqual({ kind: 'none' });
    expect(parseAuthCallback('no-es-una-url')).toEqual({ kind: 'none' });
  });

  it('distingue la cancelación en Google de otros fallos', () => {
    expect(isCancelledAuthError('access_denied', null)).toBe(true);
    expect(isCancelledAuthError('server_error', 'oauth_cancelled')).toBe(true);
    expect(isCancelledAuthError('server_error', 'unexpected_failure')).toBe(false);
  });

  it('acepta solo rutas internas seguras como retorno después del login', () => {
    expect(sanitizeReturnUrl('/movimientos?filtro=1#lista')).toBe('/movimientos?filtro=1#lista');
    expect(sanitizeReturnUrl('/login')).toBeNull();
    expect(sanitizeReturnUrl('/login?returnUrl=/dashboard')).toBeNull();
    expect(sanitizeReturnUrl('//evil.example/ruta')).toBeNull();
    expect(sanitizeReturnUrl('https://evil.example/ruta')).toBeNull();
    expect(sanitizeReturnUrl('/\\evil.example')).toBeNull();
    expect(sanitizeReturnUrl(null)).toBeNull();
  });

  it('valida y normaliza la sesión guardada en almacenamiento', () => {
    expect(parseStoredSession(JSON.stringify(session))).toEqual(session);
    expect(parseStoredSession(null)).toBeNull();
    expect(parseStoredSession('{no-json')).toBeNull();
    expect(parseStoredSession(JSON.stringify({ ...session, accessToken: '' }))).toBeNull();
    expect(parseStoredSession(JSON.stringify({ ...session, expiresAt: 'mañana' }))).toBeNull();
    expect(parseStoredSession(JSON.stringify({ ...session, user: { id: 'x' } }))).toBeNull();
  });

  it('extrae el perfil de Google del usuario de respuesta de Supabase', () => {
    expect(
      parseAuthUser({
        id: 'u-1',
        email: 'ana@example.com',
        user_metadata: {
          full_name: 'Ana Prueba',
          avatar_url: 'https://example.com/a.png',
        },
      }),
    ).toEqual({
      id: 'u-1',
      email: 'ana@example.com',
      name: 'Ana Prueba',
      avatarUrl: 'https://example.com/a.png',
    });

    expect(
      parseAuthUser({
        sub: 'u-2',
        email: 'luis@example.com',
        user_metadata: { name: 'Luis' },
      }),
    ).toEqual({
      id: 'u-2',
      email: 'luis@example.com',
      name: 'Luis',
      avatarUrl: null,
    });

    expect(parseAuthUser({ id: 'u-3', email: '' })).toBeNull();
    expect(parseAuthUser(null)).toBeNull();
  });

  it('convierte la respuesta de tokens en sesión con vencimiento calculado', () => {
    const parsed = parseTokenResponse(
      {
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        expires_in: 3600,
        user: {
          id: 'user-1',
          email: 'ana@example.com',
          user_metadata: {
            full_name: 'Ana Prueba',
            avatar_url: 'https://example.com/ana.png',
          },
        },
      },
      { now: 1_000_000 },
    );

    expect(parsed).toEqual({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresAt: 4_600_000,
      user,
    });

    expect(
      parseTokenResponse(
        {
          access_token: 'access-2',
          expires_at: 2_000,
        },
        { user, refreshToken: 'old-refresh' },
      ),
    ).toMatchObject({
      accessToken: 'access-2',
      refreshToken: 'old-refresh',
      expiresAt: 2_000_000,
      user,
    });

    expect(parseTokenResponse({ access_token: 'x', expires_in: 3600 })).toBeNull();
    expect(
      parseTokenResponse({
        access_token: 'x',
        refresh_token: 'y',
        user: { id: 'u-1', email: 'ana@example.com' },
      }),
    ).toBeNull();
  });

  it('detecta sesiones dentro del margen de renovación', () => {
    expect(isSessionExpiring(session, session.expiresAt - 61_000, 60_000)).toBe(false);
    expect(isSessionExpiring(session, session.expiresAt - 60_000, 60_000)).toBe(true);
    expect(isSessionExpiring(session, session.expiresAt + 1_000, 60_000)).toBe(true);
  });

  it('genera code_challenge S256 conforme a RFC 7636', async () => {
    const challenge = await createCodeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    expect(base64UrlEncode(new Uint8Array([0xfb, 0xff]))).toBe('-_8');
  });
});
