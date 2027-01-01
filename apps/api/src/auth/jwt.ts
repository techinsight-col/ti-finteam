import { z } from 'zod';
import { JwksUnavailableError, type JwksStore } from './jwks';

export const AUTH_ERROR_CODES = {
  missing: 'token_ausente',
  invalid: 'token_invalido',
  expired: 'token_expirado',
} as const;

export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[keyof typeof AUTH_ERROR_CODES];

export const EXPECTED_AUDIENCE = 'authenticated';
export const EXPECTED_ALGORITHM = 'ES256';

export interface VerifiedJwtClaims {
  readonly sub: string;
  readonly email: string;
  readonly name: string;
  readonly avatar: string | null;
  readonly emailVerified: boolean;
}

export type JwtVerificationResult =
  | { readonly ok: true; readonly claims: VerifiedJwtClaims }
  | { readonly ok: false; readonly code: AuthErrorCode };

export interface VerifyJwtOptions {
  readonly issuer: string;
  readonly jwksStore: JwksStore;
  readonly nowMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function metadataString(metadata: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = nonEmptyString(metadata[key]);
    if (value) {
      return value;
    }
  }
  return null;
}

function decodeBase64Url(segment: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) {
    return null;
  }

  try {
    const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

function decodeJsonSegment(segment: string): Record<string, unknown> | null {
  const bytes = decodeBase64Url(segment);
  if (!bytes) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function extractBearerToken(authorization: string | undefined): string | null {
  if (!authorization) {
    return null;
  }

  const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  return match?.[1] ?? null;
}

function isExpectedAudience(value: unknown): boolean {
  if (typeof value === 'string') {
    return value === EXPECTED_AUDIENCE;
  }
  return Array.isArray(value) && value.some((item) => item === EXPECTED_AUDIENCE);
}

function invalid(): JwtVerificationResult {
  return { ok: false, code: AUTH_ERROR_CODES.invalid };
}

function extractClaims(payload: Record<string, unknown>, sub: string): VerifiedJwtClaims {
  const metadata = isRecord(payload['user_metadata']) ? payload['user_metadata'] : {};
  const email = nonEmptyString(payload['email']) ?? metadataString(metadata, 'email') ?? '';
  const localPart = email.split('@')[0] ?? '';
  const name =
    metadataString(metadata, 'full_name', 'name') ??
    (localPart.length > 0 ? localPart : null) ??
    'Usuario';
  const avatar = metadataString(metadata, 'avatar_url', 'picture', 'avatarUrl');

  const topLevelEmailVerified = payload['email_verified'];
  // Supabase puede exponer `email_verified` como claim de nivel superior o en
  // `user_metadata` según el proveedor; nunca se infiere de un JWT válido.
  const emailVerified =
    topLevelEmailVerified === true ||
    (topLevelEmailVerified === undefined && metadata['email_verified'] === true);

  return {
    sub,
    email,
    name,
    avatar,
    emailVerified,
  };
}

/**
 * Verifica de forma stateless un JWT de Supabase con ES256 y JWKS (ADR-018).
 * Nunca registra ni devuelve el token; solo las claims mínimas del perfil.
 */
export async function verifyJwt(
  token: string,
  options: VerifyJwtOptions,
): Promise<JwtVerificationResult> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return invalid();
  }

  const [headerPart, payloadPart, signaturePart] = parts;
  if (!headerPart || !payloadPart || !signaturePart) {
    return invalid();
  }

  const header = decodeJsonSegment(headerPart);
  if (header?.['alg'] !== EXPECTED_ALGORITHM) {
    return invalid();
  }

  const kid = nonEmptyString(header?.['kid']);
  if (!kid) {
    return invalid();
  }

  const payload = decodeJsonSegment(payloadPart);
  const signature = decodeBase64Url(signaturePart);
  if (!payload || !signature) {
    return invalid();
  }

  let key: CryptoKey | null;
  try {
    key = await options.jwksStore.getKey(kid);
  } catch (error) {
    if (error instanceof JwksUnavailableError) {
      throw error;
    }
    throw new JwksUnavailableError('No se pudo resolver la clave pública del JWT.', {
      cause: error,
    });
  }
  if (!key) {
    return invalid();
  }

  const signingInput = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
  const signatureValid = await crypto.subtle
    .verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, signingInput)
    .catch(() => false);
  if (!signatureValid) {
    return invalid();
  }

  const sub = nonEmptyString(payload['sub']);
  if (!sub) {
    return invalid();
  }

  const issuer = nonEmptyString(payload['iss']);
  if (issuer !== options.issuer) {
    return invalid();
  }

  if (!isExpectedAudience(payload['aud'])) {
    return invalid();
  }

  const exp = payload['exp'];
  if (typeof exp !== 'number' || !Number.isFinite(exp)) {
    return invalid();
  }

  const nowSeconds = (options.nowMs ?? Date.now()) / 1000;
  if (nowSeconds >= exp) {
    return { ok: false, code: AUTH_ERROR_CODES.expired };
  }

  const nbf = payload['nbf'];
  if (nbf !== undefined) {
    if (typeof nbf !== 'number' || !Number.isFinite(nbf) || nowSeconds < nbf) {
      return invalid();
    }
  }

  const claims = extractClaims(payload, sub);
  if (!z.email().safeParse(claims.email).success) {
    return invalid();
  }

  return { ok: true, claims };
}
