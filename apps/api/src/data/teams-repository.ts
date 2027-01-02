import { z } from 'zod';
import { TeamRoleSchema, TeamStatusSchema, type Team } from '@finteam/contracts';
import type { DataClient } from './postgrest-client';

const CreatedTeamRowSchema = z.object({
  Id: z.uuid(),
  Nombre: z.string().min(1),
  Estado: TeamStatusSchema,
});

const UpdatedTeamRowSchema = CreatedTeamRowSchema;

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
 * Renombra un equipo mediante la función RPC `renombrar_equipo`.
 * La base valida que quien llama sea administrador activo, que el equipo esté
 * activo y que el nombre recortado tenga entre 3 y 60 caracteres.
 */
export async function renameTeam(data: DataClient, teamId: string, name: string): Promise<Team> {
  const row = await data.rpc(
    'renombrar_equipo',
    {
      equipo: teamId,
      nombre: name,
    },
    UpdatedTeamRowSchema,
  );

  return {
    id: row.Id,
    name: row.Nombre,
    status: row.Estado,
    role: 'ADMIN',
  };
}

/**
 * Cierra de forma irreversible un equipo mediante la función RPC
 * `cerrar_equipo`. La confirmación debe coincidir con el nombre actual del
 * equipo; la base cancela las invitaciones PENDIENTE y conserva los datos.
 */
export async function closeTeam(
  data: DataClient,
  teamId: string,
  confirmation: string,
): Promise<Team> {
  const row = await data.rpc(
    'cerrar_equipo',
    {
      equipo: teamId,
      confirmacion: confirmation,
    },
    UpdatedTeamRowSchema,
  );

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
