/**
 * Configuración del acceso a datos de la API con el JWT del usuario (US-1.5).
 *
 * El módulo HTTP solo necesita la URL de Supabase y la clave pública `anon`
 * (la misma que usa el frontend). La clave de service role no forma parte de
 * este entorno: vive aislada en el módulo del cron (ADR-005).
 */
export interface DataConfig {
  readonly supabaseUrl: string;
  readonly anonKey: string;
}

export class DataConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DataConfigurationError';
  }
}

export function resolveDataConfig(env: {
  readonly SUPABASE_URL?: string;
  readonly SUPABASE_ANON_KEY?: string;
}): DataConfig {
  const supabaseUrl = (env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const anonKey = (env.SUPABASE_ANON_KEY ?? '').trim();

  if (!supabaseUrl || !anonKey) {
    throw new DataConfigurationError('Falta SUPABASE_URL o SUPABASE_ANON_KEY.');
  }

  return { supabaseUrl, anonKey };
}
