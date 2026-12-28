import { DataConfigurationError } from '../data/config';
import {
  createPostgrestDataClient,
  type DataClient,
  type PostgrestClientOptions,
} from '../data/postgrest-client';

export interface CronBindings {
  readonly SUPABASE_URL?: string;
  readonly SUPABASE_SERVICE_ROLE_KEY?: string;
}

export interface ServiceRoleClientOptions {
  readonly fetchFn?: typeof fetch;
  readonly maxRequests?: number;
}

/**
 * Único punto autorizado para crear un cliente con la clave de service role
 * (ADR-005). Queda reservado al módulo del Cron Trigger (US-1.18); el módulo
 * HTTP de la API no importa este archivo ni recibe esa clave en su entorno.
 */
export function createServiceRoleClient(
  env: CronBindings,
  options: ServiceRoleClientOptions = {},
): DataClient {
  const supabaseUrl = (env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();

  if (!supabaseUrl || !serviceRoleKey) {
    throw new DataConfigurationError('Falta SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.');
  }

  const clientOptions: PostgrestClientOptions = {
    supabaseUrl,
    apiKey: serviceRoleKey,
    bearerToken: serviceRoleKey,
    ...(options.fetchFn === undefined ? {} : { fetchFn: options.fetchFn }),
    ...(options.maxRequests === undefined ? {} : { maxRequests: options.maxRequests }),
  };
  return createPostgrestDataClient(clientOptions);
}
