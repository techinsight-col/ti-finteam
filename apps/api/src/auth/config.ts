export interface AuthConfig {
  readonly issuer: string;
  readonly jwksUrl: string;
}

export class AuthConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthConfigurationError';
  }
}

function trimTrailingSlashes(value: string | undefined): string {
  return (value ?? '').trim().replace(/\/+$/, '');
}

/**
 * Resuelve el emisor esperado y la URL del JWKS a partir del entorno de la API.
 * `SUPABASE_JWT_ISSUER` es opcional si está `SUPABASE_URL`: en ese caso se
 * deriva `${SUPABASE_URL}/auth/v1` (ADR-018).
 */
export function resolveAuthConfig(env: {
  readonly SUPABASE_URL?: string;
  readonly SUPABASE_JWT_ISSUER?: string;
}): AuthConfig {
  const supabaseUrl = trimTrailingSlashes(env.SUPABASE_URL);
  const configuredIssuer = trimTrailingSlashes(env.SUPABASE_JWT_ISSUER);
  const issuer = configuredIssuer || (supabaseUrl ? `${supabaseUrl}/auth/v1` : '');

  if (!issuer) {
    throw new AuthConfigurationError('Falta SUPABASE_URL o SUPABASE_JWT_ISSUER.');
  }

  const jwksUrl = supabaseUrl
    ? `${supabaseUrl}/auth/v1/.well-known/jwks.json`
    : `${issuer}/.well-known/jwks.json`;

  return { issuer, jwksUrl };
}
