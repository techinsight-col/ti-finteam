import { z } from 'zod';
import { TeamRoleSchema, TeamStatusSchema, type Team } from '@finteam/contracts';
import type { DataClient } from './postgrest-client';

const CreatedTeamRowSchema = z.object({
  Id: z.uuid(),
  Nombre: z.string().min(1),
  Estado: TeamStatusSchema,
});

const MyTeamRowSchema = z.object({
  Rol: TeamRoleSchema,
  Equipos: z.object({
    Id: z.uuid(),
    Nombre: z.string().min(1),
    Estado: TeamStatusSchema,
  }),
});

/**
 * Crea un equipo y la membresía ADMIN del usuario autenticado mediante la
 * función RPC `crear_equipo`. La identidad la toma la base de datos de
 * `auth.uid()`; la API no envía el id del usuario.
 */
export async function createTeam(data: DataClient, name: string): Promise<Team> {
  const row = await data.rpc('crear_equipo', { nombre: name }, CreatedTeamRowSchema);

  return {
    id: row.Id,
    name: row.Nombre,
    status: row.Estado,
    role: 'ADMIN',
  };
}

/**
 * Lista los equipos ACTIVOS donde el usuario tiene una membresía ACTIVA,
 * con su rol. RLS filtra las filas con el JWT del usuario.
 */
export async function listMyTeams(data: DataClient, userId: string): Promise<Team[]> {
  const rows = await data.select(
    'IntegrantesEquipo',
    {
      columns: 'Rol,Estado,Equipos!inner(Id,Nombre,Estado)',
      filters: {
        UsuarioId: `eq.${userId}`,
        Estado: 'eq.ACTIVO',
        'Equipos.Estado': 'eq.ACTIVO',
      },
    },
    MyTeamRowSchema,
  );

  return rows
    .filter((row) => row.Equipos.Estado === 'ACTIVO')
    .map((row) => ({
      id: row.Equipos.Id,
      name: row.Equipos.Nombre,
      status: row.Equipos.Estado,
      role: row.Rol,
    }));
}
