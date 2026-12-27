export const LOGIN_PATH = '/login';
export const DEFAULT_AUTHENTICATED_ROUTE = '/dashboard';

export const AUTH_STORAGE_KEYS = {
  session: 'finteam.auth.session',
  pkceVerifier: 'finteam.auth.pkceVerifier',
  returnUrl: 'finteam.auth.returnUrl',
  activeTeam: 'finteam.equipoActivo',
} as const;

export const AUTH_ERROR_MESSAGES = {
  cancelled: 'Cancelaste el inicio de sesión con Google. Puedes intentarlo de nuevo.',
  failed: 'No se pudo completar el inicio de sesión con Google. Inténtalo de nuevo.',
  expired: 'Tu sesión expiró. Inicia sesión de nuevo para continuar.',
  notConfigured: 'El inicio de sesión no está configurado en este entorno. Inténtalo más tarde.',
} as const;

export interface AuthConfig {
  readonly supabaseUrl: string;
  readonly supabaseAnonKey: string;
}

export interface AuthUser {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly avatarUrl: string | null;
}

export interface AuthSession {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresAt: number;
  readonly user: AuthUser;
}

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export type AuthCallback =
  | { readonly kind: 'none' }
  | { readonly kind: 'code'; readonly code: string }
  | { readonly kind: 'error'; readonly error: string; readonly errorCode: string | null };

export interface TokenResponseFallback {
  readonly user?: AuthUser;
  readonly refreshToken?: string;
  readonly now?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

export function parseAuthUser(value: unknown): AuthUser | null {
  if (!isRecord(value)) {
    return null;
  }

  const id = nonEmptyString(value['id']) ?? nonEmptyString(value['sub']);
  const email = nonEmptyString(value['email']);
  if (!id || !email) {
    return null;
  }

  const metadata = isRecord(value['user_metadata']) ? value['user_metadata'] : {};
  const rawName =
    nonEmptyString(metadata['full_name']) ??
    nonEmptyString(metadata['name']) ??
    nonEmptyString(value['name']) ??
    email;
  const rawAvatar =
    nonEmptyString(metadata['avatar_url']) ??
    nonEmptyString(metadata['picture']) ??
    nonEmptyString(value['avatar_url']) ??
    nonEmptyString(value['avatarUrl']);

  return {
    id,
    email,
    name: rawName,
    avatarUrl: rawAvatar,
  };
}

export function parseStoredSession(raw: string | null): AuthSession | null {
  if (!raw) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return null;
    }

    const accessToken = nonEmptyString(parsed['accessToken']);
    const refreshToken = nonEmptyString(parsed['refreshToken']);
    const expiresAt = parsed['expiresAt'];
    const user = parseAuthUser(parsed['user']);
    if (
      !accessToken ||
      !refreshToken ||
      typeof expiresAt !== 'number' ||
      !Number.isFinite(expiresAt) ||
      expiresAt <= 0 ||
      !user
    ) {
      return null;
    }

    return { accessToken, refreshToken, expiresAt, user };
  } catch {
    return null;
  }
}

export function parseTokenResponse(
  payload: unknown,
  fallback: TokenResponseFallback = {},
): AuthSession | null {
  if (!isRecord(payload)) {
    return null;
  }

  const accessToken = nonEmptyString(payload['access_token']);
  const refreshToken =
    nonEmptyString(payload['refresh_token']) ?? nonEmptyString(fallback.refreshToken);
  if (!accessToken || !refreshToken) {
    return null;
  }

  const now = fallback.now ?? Date.now();
  const rawExpiresAt = payload['expires_at'];
  const rawExpiresIn = payload['expires_in'];
  let expiresAt: number | null = null;

  if (typeof rawExpiresAt === 'number' && Number.isFinite(rawExpiresAt) && rawExpiresAt > 0) {
    expiresAt = rawExpiresAt * 1000;
  } else if (
    typeof rawExpiresIn === 'number' &&
    Number.isFinite(rawExpiresIn) &&
    rawExpiresIn > 0
  ) {
    expiresAt = now + rawExpiresIn * 1000;
  }

  if (expiresAt === null) {
    return null;
  }

  const user = parseAuthUser(payload['user']) ?? fallback.user;
  if (!user) {
    return null;
  }

  return { accessToken, refreshToken, expiresAt, user };
}

export function parseAuthCallback(href: string): AuthCallback {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return { kind: 'none' };
  }

  const error = nonEmptyString(url.searchParams.get('error'));
  const errorCode = nonEmptyString(url.searchParams.get('error_code'));
  if (error) {
    return { kind: 'error', error, errorCode };
  }

  const code = nonEmptyString(url.searchParams.get('code'));
  if (code) {
    return { kind: 'code', code };
  }

  const hash = url.hash.startsWith('#') ? url.hash.slice(1) : url.hash;
  if (hash) {
    const hashParams = new URLSearchParams(hash);
    const hashError = nonEmptyString(hashParams.get('error'));
    if (hashError) {
      return {
        kind: 'error',
        error: hashError,
        errorCode: nonEmptyString(hashParams.get('error_code')),
      };
    }
  }

  return { kind: 'none' };
}

export function isCancelledAuthError(error: string, errorCode: string | null): boolean {
  return (
    error === 'access_denied' ||
    error === 'oauth_cancelled' ||
    errorCode === 'access_denied' ||
    errorCode === 'oauth_cancelled' ||
    errorCode === 'user_cancelled'
  );
}

export function sanitizeReturnUrl(value: string | null): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return null;
  }

  try {
    const base = 'http://finteam.invalid';
    const url = new URL(value, base);
    if (url.origin !== base) {
      return null;
    }
    if (url.pathname === LOGIN_PATH || url.pathname.startsWith(`${LOGIN_PATH}/`)) {
      return null;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

export function isSessionExpiring(session: AuthSession, now: number, marginMs: number): boolean {
  return session.expiresAt - now <= marginMs;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function createCodeVerifier(byteLength = 64): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

export async function createCodeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64UrlEncode(new Uint8Array(digest));
}
