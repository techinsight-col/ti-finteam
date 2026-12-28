import { z } from 'zod';
import type { MeResponse } from '@finteam/contracts';
import type { DataClient } from './postgrest-client';

const ProfileRowSchema = z.object({
  Id: z.uuid(),
  Nombre: z.string().min(1),
  Email: z.email(),
  Avatar: z.string().min(1).nullable(),
});

/**
 * Lee el perfil del usuario autenticado desde `public.Usuarios` usando su JWT.
 * La política RLS `Usuarios_Select_Propio` limita el resultado a su propia fila.
 */
export async function getMyProfile(data: DataClient, userId: string): Promise<MeResponse | null> {
  const rows = await data.select(
    'Usuarios',
    {
      columns: 'Id,Nombre,Email,Avatar',
      filters: { Id: `eq.${userId}` },
      limit: 1,
    },
    ProfileRowSchema,
  );

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    id: row.Id,
    name: row.Nombre,
    email: row.Email,
    avatar: row.Avatar,
  };
}
