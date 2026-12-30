import { z } from 'zod';
import { InvitationStatusSchema, type Invitation } from '@finteam/contracts';
import type { DataClient } from './postgrest-client';

const IsoTimestampSchema = z.iso.datetime({ offset: true });

const CreatedInvitationRowSchema = z.object({
  Id: z.uuid(),
  EquipoId: z.uuid(),
  Email: z.email(),
  Estado: InvitationStatusSchema,
  FechaExpiracion: IsoTimestampSchema,
});

export interface CreateInvitationInput {
  readonly teamId: string;
  readonly email: string;
  readonly tokenHash: string;
  readonly expiresAt: Date;
}

/**
 * Crea una invitación PENDIENTE mediante la función RPC `crear_invitacion`.
 * La API solo envía el correo normalizado, el hash SHA-256 del token y la
 * fecha de expiración; la identidad y las invariantes se validan en la base.
 */
export async function createInvitation(
  data: DataClient,
  input: CreateInvitationInput,
): Promise<Invitation> {
  const row = await data.rpc(
    'crear_invitacion',
    {
      equipo: input.teamId,
      email: input.email,
      token_hash: input.tokenHash,
      expira: input.expiresAt.toISOString(),
    },
    CreatedInvitationRowSchema,
  );

  return {
    id: row.Id,
    teamId: row.EquipoId,
    email: row.Email,
    status: row.Estado,
    expiresAt: new Date(row.FechaExpiracion).toISOString(),
  };
}
