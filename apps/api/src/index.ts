import { createApp, type ApiBindings } from './app';
import { handleScheduled, type CronEnv } from './cron/handler';

type WorkerEnv = ApiBindings & CronEnv;

const app = createApp();

/**
 * Punto de entrada del Worker de la API de FinTeam.
 *
 * - `fetch`: endpoints HTTP; solo usa el entorno del módulo HTTP (clave `anon`
 *   y JWT del usuario).
 * - `scheduled`: único Cron Trigger diario (US-1.18); delega en el módulo
 *   aislado del cron, el único que lee la clave de service role (ADR-005).
 */
const worker = {
  fetch: (request: Request, env: WorkerEnv, ctx: ExecutionContext) => app.fetch(request, env, ctx),
  scheduled: (controller: ScheduledController, env: WorkerEnv) => handleScheduled(controller, env),
} satisfies ExportedHandler<WorkerEnv>;

export default worker;
