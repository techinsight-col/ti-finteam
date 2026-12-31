const RELATIVE_BASE = 'http://finteam.invalid';
const INVITATION_SEGMENT = 'invitar';
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,256}$/;

/**
 * Extrae el token de un enlace de invitación pegado por el usuario (US-1.7).
 * Acepta una URL absoluta http(s) o una ruta relativa `/invitar/:token`.
 */
export function extractInvitationToken(rawLink: string): string | null {
  const trimmed = rawLink.trim();
  if (!trimmed) {
    return null;
  }

  let url: URL;
  try {
    url = new URL(trimmed, RELATIVE_BASE);
  } catch {
    return null;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return null;
  }

  const segments = url.pathname.split('/').filter((segment) => segment.length > 0);
  if (segments.length !== 2 || segments[0] !== INVITATION_SEGMENT) {
    return null;
  }

  let token: string;
  try {
    token = decodeURIComponent(segments[1] ?? '');
  } catch {
    return null;
  }

  return isValidInvitationToken(token) ? token : null;
}

export function isValidInvitationToken(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}

export function invitationPath(token: string): string {
  return `/${INVITATION_SEGMENT}/${encodeURIComponent(token)}`;
}
