import { z } from 'zod';
import { createServiceRoleClient, type CronBindings } from './service-role-client';

/**
 * Expresión del único Cron Trigger del Worker (US-1.18 / P-1.5).
 * 06:00 America/Bogota (UTC-5, sin horario de verano) = 11:00 UTC.
 */
export const HEARTBEAT_CRON = '0 11 * * *';

const HeartbeatRowSchema = z.object({
  Id: z.string().min(1),
});

export interface HeartbeatOptions {
  readonly fetchFn?: typeof fetch;
  readonly now?: () => number;
  readonly cron?: string;
}

export interface HeartbeatResult {
  readonly ok: boolean;
  readonly cpuMs: number;
}

interface HeartbeatLogEntry {
  readonly result: 'ok' | 'error';
  readonly cpuMs: number;
  readonly cron: string | undefined;
  readonly errorName?: string;
}

function logHeartbeat(entry: HeartbeatLogEntry): void {
  const payload = {
    event: 'cron.heartbeat',
    result: entry.result,
    cpuMs: entry.cpuMs,
    ...(entry.cron === undefined ? {} : { cron: entry.cron }),
    ...(entry.errorName === undefined ? {} : { errorName: entry.errorName }),
  };

  if (entry.result === 'ok') {
    console.info('cron.heartbeat', payload);
  } else {
    console.error('cron.heartbeat', payload);
  }
}

/**
 * Latido diario contra Supabase: una única consulta de solo lectura con el
 * cliente aislado de service role (ADR-005). Registra resultado y CPU en
 * Workers Logs y nunca propaga el error al resto del Worker. El MVP 4 ampliará
 * esta misma tarea con las recurrencias sin crear otro Cron Trigger.
 */
export async function runHeartbeat(
  env: CronBindings,
  options: HeartbeatOptions = {},
): Promise<HeartbeatResult> {
  const now = options.now ?? (() => performance.now());
  const startedAt = now();

  try {
    const client = createServiceRoleClient(env, {
      ...(options.fetchFn === undefined ? {} : { fetchFn: options.fetchFn }),
      // El latido es una sola consulta de solo lectura.
      maxRequests: 1,
    });
    await client.select('Usuarios', { columns: 'Id', limit: 1 }, HeartbeatRowSchema);

    const cpuMs = Math.round((now() - startedAt) * 1000) / 1000;
    logHeartbeat({ result: 'ok', cpuMs, cron: options.cron });
    return { ok: true, cpuMs };
  } catch (error) {
    const cpuMs = Math.round((now() - startedAt) * 1000) / 1000;
    // Solo el nombre del error: nunca mensajes, URL ni cabeceras con el JWT.
    const errorName = error instanceof Error ? error.name : 'Error';
    logHeartbeat({ result: 'error', cpuMs, cron: options.cron, errorName });
    return { ok: false, cpuMs };
  }
}
