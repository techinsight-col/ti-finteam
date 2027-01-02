import type { CronBindings } from './service-role-client';
import { runHeartbeat } from './heartbeat';

export type CronEnv = CronBindings;

export interface CronController {
  readonly cron?: string;
}

/**
 * Manejador del evento `scheduled` del Worker. El fallo del latido ya queda
 * registrado dentro de `runHeartbeat`, de modo que el evento termina sin
 * afectar a los endpoints HTTP de la API.
 */
export async function handleScheduled(controller: CronController, env: CronEnv): Promise<void> {
  await runHeartbeat(env, controller.cron === undefined ? {} : { cron: controller.cron });
}
