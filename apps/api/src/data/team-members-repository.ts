import { z } from 'zod';
import { TeamRoleSchema, type TeamMember, type TeamRole } from '@finteam/contracts';
import type { DataClient } from './postgrest-client';

const IsoTimestampSchema = z.iso.datetime({ offset: true });

const TeamMemberRowSchema = z.object({
  Rol: TeamRoleSchema,
  FechaIngreso: IsoTimestampSchema,
  Usuarios: z.object({
    Id: z.uuid(),
    Nombre: z.string().min(1),
    Email: z.email(),
    Avatar: z.string().min(1).nullable(),
  }),
});

const UpdatedMemberRowSchema = z.object({
  Id: z.uuid(),
  Nombre: z.string().min(1),
  Email: z.email(),
  Avatar: z.string().min(1).nullable(),
  Rol: TeamRoleSchema,
  FechaIngreso: IsoTimestampSchema,
});

const RetiredMemberRowSchema = z.object({
  Id: z.uuid(),
  Estado: z.literal('RETIRADO'),
  FechaRetiro: IsoTimestampSchema,
});

function toTeamMember(row: z.infer<typeof UpdatedMemberRowSchema>): TeamMember {
  return {
    id: row.Id,
    name: row.Nombre,
    email: row.Email,
    avatar: row.Avatar,
    role: row.Rol,
    joinedAt: new Date(row.FechaIngreso).toISOString(),
  };
}

function roleRank(role: 'ADMIN' | 'INTEGRANTE'): number {
  return role === 'ADMIN' ? 0 : 1;
}

/**
 * Lista los integrantes ACTIVOS del equipo con los administradores primero.
 *
 * RLS filtra con el JWT del usuario: un integrante activo ve las membresías y
 * los perfiles de su equipo; un usuario ajeno o retirado recibe una lista
 * vacía, que la ruta traduce a 404 para no revelar que el equipo existe.
 */
export async function listTeamMembers(
  data: DataClient,
  teamId: string,
): Promise<TeamMember[] | null> {
  const rows = await data.select(
    'IntegrantesEquipo',
    {
      columns: 'Rol,FechaIngreso,Usuarios!inner(Id,Nombre,Email,Avatar)',
      filters: {
        EquipoId: `eq.${teamId}`,
        Estado: 'eq.ACTIVO',
      },
    },
    TeamMemberRowSchema,
  );

  if (rows.length === 0) {
    return null;
  }

  return rows
    .map((row) => ({
      id: row.Usuarios.Id,
      name: row.Usuarios.Nombre,
      email: row.Usuarios.Email,
      avatar: row.Usuarios.Avatar,
      role: row.Rol,
      joinedAt: new Date(row.FechaIngreso).toISOString(),
    }))
    .sort((a, b) => {
      const byRole = roleRank(a.role) - roleRank(b.role);
      if (byRole !== 0) {
        return byRole;
      }
      const byJoinedAt = a.joinedAt.localeCompare(b.joinedAt);
      if (byJoinedAt !== 0) {
        return byJoinedAt;
      }
      return a.name.localeCompare(b.name, 'es');
    });
}

/**
 * Cambia el rol de un integrante activo mediante la función RPC `cambiar_rol`.
 * La base valida que quien llama sea administrador activo, que el objetivo sea
 * integrante activo y que el equipo conserve al menos un administrador.
 */
export async function updateMemberRole(
  data: DataClient,
  teamId: string,
  userId: string,
  role: TeamRole,
): Promise<TeamMember> {
  const row = await data.rpc(
    'cambiar_rol',
    {
      equipo: teamId,
      usuario: userId,
      rol: role,
    },
    UpdatedMemberRowSchema,
  );

  return toTeamMember(row);
}

/**
 * Retira a un integrante activo mediante la función RPC `retirar_integrante`.
 * La base valida que quien llama sea administrador activo, que el objetivo sea
 * integrante activo y que el equipo conserve al menos un administrador; la
 * membresía pasa a RETIRADO con fecha de retiro sin borrar filas.
 */
export async function removeTeamMember(
  data: DataClient,
  teamId: string,
  userId: string,
): Promise<void> {
  await data.rpc(
    'retirar_integrante',
    {
      equipo: teamId,
      usuario: userId,
    },
    RetiredMemberRowSchema,
  );
}

/**
 * Abandona un equipo mediante la función RPC `abandonar_equipo`.
 * La identidad sale del JWT del usuario; la base valida que sea integrante
 * activo, que el equipo esté activo y que no sea el último administrador.
 */
export async function leaveTeam(data: DataClient, teamId: string): Promise<void> {
  await data.rpc(
    'abandonar_equipo',
    {
      equipo: teamId,
    },
    RetiredMemberRowSchema,
  );
}
