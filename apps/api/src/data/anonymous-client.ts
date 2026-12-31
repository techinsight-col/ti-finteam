import type { DataConfig } from './config';
import {
  createPostgrestDataClient,
  type DataClient,
  type PostgrestClientOptions,
} from './postgrest-client';

export interface AnonymousDataClientOptions {
  readonly fetchFn?: typeof fetch;
  readonly maxRequests?: number;
}

/**
 * Crea el cliente de datos público de una petición sin sesión.
 *
 * Solo envía la clave `anon` en `apikey` y ningún `Authorization`, de modo que
 * PostgREST evalúa la petición con el rol `anon`: sin acceso a tablas y con
 * ejecución únicamente de las funciones RPC concedidas a ese rol (US-1.11).
 */
export function createAnonymousDataClient(
  config: DataConfig,
  options: AnonymousDataClientOptions = {},
): DataClient {
  const clientOptions: PostgrestClientOptions = {
    supabaseUrl: config.supabaseUrl,
    apiKey: config.anonKey,
    ...(options.fetchFn === undefined ? {} : { fetchFn: options.fetchFn }),
    ...(options.maxRequests === undefined ? {} : { maxRequests: options.maxRequests }),
  };
  return createPostgrestDataClient(clientOptions);
}
