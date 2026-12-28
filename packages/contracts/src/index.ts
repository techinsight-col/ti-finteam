import { z } from 'zod';

/**
 * Contratos compartidos entre la API y el frontend.
 *
 * Este paquete es la única fuente de verdad para los tipos que cruzan la
 * frontera red. La API valida y serializa con estos esquemas y genera
 * `openapi.yaml` a partir de ellos.
 */

/** Versión del paquete de contratos, útil para diagnóstico. */
export const CONTRACTS_VERSION = '0.1.0';

/** Entornos soportados por la aplicación. */
export const EnvironmentSchema = z.enum(['local', 'dev', 'prod']);
export type Environment = z.infer<typeof EnvironmentSchema>;

/** Respuesta de `GET /api/v1/health`. */
export const HealthResponseSchema = z
  .object({
    status: z.literal('ok'),
    version: z.string().min(1),
    env: EnvironmentSchema,
    time: z.iso.datetime(),
  })
  .strict();
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

/** Respuesta de `GET /api/v1/me` (US-1.4). */
export const MeResponseSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    email: z.email(),
    avatar: z.string().min(1).nullable(),
  })
  .strict();
export type MeResponse = z.infer<typeof MeResponseSchema>;

/** Detalle de un error de validación de Zod. */
export const ValidationIssueSchema = z
  .object({
    path: z.string(),
    message: z.string(),
  })
  .strict();
export type ValidationIssue = z.infer<typeof ValidationIssueSchema>;

/**
 * Formato uniforme de error basado en RFC 9457 (`application/problem+json`).
 * `requestId` permite correlacionar la respuesta con el registro del servidor.
 * `code` identifica el error de dominio cuando aplica (por ejemplo
 * `token_expirado` en los 401 de autenticación).
 */
export const ProblemDetailsSchema = z
  .object({
    type: z.string().min(1),
    title: z.string().min(1),
    status: z.number().int().min(100).max(599),
    detail: z.string(),
    instance: z.string().optional(),
    requestId: z.string().min(1),
    code: z.string().min(1).optional(),
    errors: z.array(ValidationIssueSchema).optional(),
  })
  .strict();
export type ProblemDetails = z.infer<typeof ProblemDetailsSchema>;
