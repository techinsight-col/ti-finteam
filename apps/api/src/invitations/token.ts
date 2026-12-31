/** Bits de entropía del token de invitación (US-1.9). */
export const INVITATION_TOKEN_BYTES = 32;

/** Formato base64url aceptado para un token de invitación en un enlace. */
export const INVITATION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,256}$/;

/** Indica si un valor tiene forma de token de invitación antes de hashearlo. */
export function isValidInvitationToken(token: string): boolean {
  return INVITATION_TOKEN_PATTERN.test(token);
}

/** Vigencia de una invitación en días (P-1.1). */
export const INVITATION_TTL_DAYS = 7;

const INVITATION_TTL_MS = INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Genera un token aleatorio de 256 bits codificado en base64url. */
export function generateInvitationToken(): string {
  const bytes = new Uint8Array(INVITATION_TOKEN_BYTES);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

/** Calcula el SHA-256 del token en hexadecimal minúsculo para guardarlo en la base. */
export async function hashInvitationToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Devuelve la fecha de expiración de una invitación creada en `nowMs` (7 días). */
export function invitationExpiresAt(nowMs: number): Date {
  return new Date(nowMs + INVITATION_TTL_MS);
}
