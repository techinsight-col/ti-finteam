import type { DataConfig } from './config';
import {
  createPostgrestDataClient,
  type DataClient,
  type PostgrestClientOptions,
} from './postgrest-client';

export interface UserDataClientOptions {
  readonly fetchFn?: typeof fetch;
  readonly maxRequests?: number;
}

/**
 * Crea el cliente de datos de una petición autenticada con el JWT del usuario.
 * La clave `anon` solo identifica al proyecto; RLS se evalúa con el JWT.
 */
export function createUserDataClient(
  config: DataConfig,
  accessToken: string,
  options: UserDataClientOptions = {},
): DataClient {
  const token = accessToken.trim();
  if (!token) {
    throw new Error('El cliente de datos del usuario requiere un JWT.');
  }

  const clientOptions: PostgrestClientOptions = {
    supabaseUrl: config.supabaseUrl,
    apiKey: config.anonKey,
    bearerToken: token,
    ...(options.fetchFn === undefined ? {} : { fetchFn: options.fetchFn }),
    ...(options.maxRequests === undefined ? {} : { maxRequests: options.maxRequests }),
  };
  return createPostgrestDataClient(clientOptions);
}
