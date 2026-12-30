import { z } from 'zod';
import { TeamRoleSchema, type TeamMember } from '@finteam/contracts';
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
