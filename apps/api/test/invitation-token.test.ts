import { describe, expect, it } from 'vitest';
import {
  generateInvitationToken,
  hashInvitationToken,
  INVITATION_TOKEN_BYTES,
  INVITATION_TTL_DAYS,
  invitationExpiresAt,
} from '../src/invitations/token';

describe('token de invitación (US-1.9)', () => {
  it('genera un token aleatorio de 256 bits en base64url sin relleno', () => {
    const token = generateInvitationToken();
    const other = generateInvitationToken();

    expect(INVITATION_TOKEN_BYTES).toBe(32);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(other).not.toBe(token);

    const padded = token.replace(/-/g, '+').replace(/_/g, '/') + '=';
    const decoded = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    expect(decoded).toHaveLength(32);
  });

  it('calcula el SHA-256 en hexadecimal minúsculo', async () => {
    await expect(hashInvitationToken('abc')).resolves.toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    const hash = await hashInvitationToken(generateInvitationToken());
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('vence a los 7 días', () => {
    const now = Date.UTC(2026, 11, 30, 12, 0, 0);
    expect(INVITATION_TTL_DAYS).toBe(7);
    expect(invitationExpiresAt(now).toISOString()).toBe('2027-01-06T12:00:00.000Z');
  });
});
