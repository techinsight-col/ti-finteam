import { z } from 'zod';
import {
  InvitationStatusSchema,
  TeamRoleSchema,
  TeamStatusSchema,
  type Invitation,
  type InvitationStatus,
  type PublicInvitation,
  type Team,
  type TeamInvitation,
} from '@finteam/contracts';
import { DataRequestError, type DataClient } from './postgrest-client';

const IsoTimestampSchema = z.iso.datetime({ offset: true });

const CreatedInvitationRowSchema = z.object({
  Id: z.uuid(),
  EquipoId: z.uuid(),
  Email: z.email(),
  Estado: InvitationStatusSchema,
  FechaExpiracion: IsoTimestampSchema,
});

const MembershipRowSchema = z.object({
  Rol: TeamRoleSchema,
  Estado: z.enum(['ACTIVO', 'RETIRADO']),
});

const ListedInvitationRowSchema = z.object({
  Id: z.uuid(),
  EquipoId: z.uuid(),
  Email: z.email(),
  Estado: InvitationStatusSchema,
  FechaExpiracion: IsoTimestampSchema,
  FechaCreacion: IsoTimestampSchema,
  Usuarios: z.object({
    Id: z.uuid(),
    Nombre: z.string().min(1),
    Email: z.email(),
  }),
});

const PublicInvitationRowSchema = z
  .object({
    Equipo: z.string().min(1),
    Invitador: z.string().min(1),
    EmailEnmascarado: z.string().regex(/^[^*@\s]\*{3}@[^@\s]+$/),
    Estado: InvitationStatusSchema,
  })
  .strict();

const AcceptInvitationRowSchema = z.object({
  Estado: z.literal('ACEPTADA'),
  Equipo: z.object({
    Id: z.uuid(),
    Nombre: z.string().min(1),
    Estado: TeamStatusSchema,
    Rol: TeamRoleSchema,
  }),
});

const RejectInvitationRowSchema = z.object({
  Estado: z.literal('RECHAZADA'),
});

export interface CreateInvitationInput {
  readonly teamId: string;
  readonly email: string;
  readonly tokenHash: string;
  readonly expiresAt: Date;
}

export type ListTeamInvitationsResult =
  | { readonly kind: 'ok'; readonly invitations: TeamInvitation[] }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'not_found' };

export type PublicInvitationLookupResult =
  | { readonly kind: 'ok'; readonly invitation: PublicInvitation }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'gone'; readonly status: Exclude<InvitationStatus, 'PENDIENTE'> };

function toInvitation(row: z.infer<typeof CreatedInvitationRowSchema>): Invitation {
  return {
    id: row.Id,
    teamId: row.EquipoId,
    email: row.Email,
    status: row.Estado,
    expiresAt: new Date(row.FechaExpiracion).toISOString(),
  };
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

  return toInvitation(row);
}

/**
 * Lista las invitaciones del equipo para un administrador activo.
 *
 * La membresía se comprueba primero para distinguir entre un ajeno (404) y un
 * integrante sin rol de administrador (403), ya que RLS devuelve una lista
 * vacía en ambos casos. Las invitaciones PENDIENTES cuya fecha de vencimiento
 * ya pasó se muestran como EXPIRADA sin necesidad de escribir en la tabla.
 */
export async function listTeamInvitations(
  data: DataClient,
  teamId: string,
  userId: string,
  nowMs: number = Date.now(),
): Promise<ListTeamInvitationsResult> {
  const memberships = await data.select(
    'IntegrantesEquipo',
    {
      columns: 'Rol,Estado',
      filters: {
        EquipoId: `eq.${teamId}`,
        UsuarioId: `eq.${userId}`,
      },
      limit: 1,
    },
    MembershipRowSchema,
  );

  const membership = memberships[0];
  if (membership?.Estado !== 'ACTIVO') {
    return { kind: 'not_found' };
  }
  if (membership.Rol !== 'ADMIN') {
    return { kind: 'forbidden' };
  }

  const rows = await data.select(
    'Invitaciones',
    {
      columns:
        'Id,EquipoId,Email,Estado,FechaExpiracion,FechaCreacion,Usuarios!inner(Id,Nombre,Email)',
      filters: { EquipoId: `eq.${teamId}` },
    },
    ListedInvitationRowSchema,
  );

  const invitations = rows
    .map((row) => {
      const expiresAt = new Date(row.FechaExpiracion).toISOString();
      const status: InvitationStatus =
        row.Estado === 'PENDIENTE' && new Date(expiresAt).getTime() <= nowMs
          ? 'EXPIRADA'
          : row.Estado;
      return {
        id: row.Id,
        teamId: row.EquipoId,
        email: row.Email,
        status,
        expiresAt,
        createdAt: new Date(row.FechaCreacion).toISOString(),
        invitedBy: {
          id: row.Usuarios.Id,
          name: row.Usuarios.Nombre,
          email: row.Usuarios.Email,
        },
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return { kind: 'ok', invitations };
}

/**
 * Consulta el resumen público mínimo de una invitación con el SHA-256 del
 * token. La función RPC `consultar_invitacion` devuelve el estado efectivo:
 * una invitación PENDIENTE vencida se informa como EXPIRADA.
 */
export async function getPublicInvitation(
  data: DataClient,
  tokenHash: string,
): Promise<PublicInvitationLookupResult> {
  let row: z.infer<typeof PublicInvitationRowSchema>;
  try {
    row = await data.rpc(
      'consultar_invitacion',
      { token_hash: tokenHash },
      PublicInvitationRowSchema,
    );
  } catch (error) {
    if (error instanceof DataRequestError && error.reason === 'invitacion_no_encontrada') {
      return { kind: 'not_found' };
    }
    throw error;
  }

  if (row.Estado !== 'PENDIENTE') {
    return { kind: 'gone', status: row.Estado };
  }

  return {
    kind: 'ok',
    invitation: {
      teamName: row.Equipo,
      invitedByName: row.Invitador,
      maskedEmail: row.EmailEnmascarado,
      status: row.Estado,
    },
  };
}

/**
 * Cancela una invitación PENDIENTE mediante la función RPC
 * `cancelar_invitacion`, que valida rol de administrador y estado en la base.
 */
export async function cancelInvitation(
  data: DataClient,
  teamId: string,
  invitationId: string,
): Promise<Invitation> {
  const row = await data.rpc(
    'cancelar_invitacion',
    {
      equipo: teamId,
      invitacion: invitationId,
    },
    CreatedInvitationRowSchema,
  );

  return toInvitation(row);
}

/**
 * Acepta una invitación mediante `aceptar_invitacion`. La función RPC valida
 * la identidad, el correo exacto, el estado, el vencimiento, el equipo activo
 * y el límite de integrantes; devuelve el equipo ya activo para el Shell.
 */
export async function acceptInvitation(data: DataClient, tokenHash: string): Promise<Team> {
  const row = await data.rpc(
    'aceptar_invitacion',
    { token_hash: tokenHash },
    AcceptInvitationRowSchema,
  );

  return {
    id: row.Equipo.Id,
    name: row.Equipo.Nombre,
    status: row.Equipo.Estado,
    role: row.Equipo.Rol,
  };
}

/**
 * Rechaza una invitación mediante `rechazar_invitacion`, que valida correo y
 * estado en la base y no crea membresía.
 */
export async function rejectInvitation(data: DataClient, tokenHash: string): Promise<'RECHAZADA'> {
  const row = await data.rpc(
    'rechazar_invitacion',
    { token_hash: tokenHash },
    RejectInvitationRowSchema,
  );
  return row.Estado;
}
