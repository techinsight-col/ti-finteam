/**
 * Contratos compartidos entre la API y el frontend.
 *
 * Los esquemas Zod (`HealthResponse`, `ProblemDetails`, etc.) se incorporan en
 * US-0.6. Este paquete es la única fuente de verdad para los tipos que cruzan
 * la frontera red.
 */

/** Versión del paquete de contratos, útil para diagnóstico. */
export const CONTRACTS_VERSION = '0.1.0';

/** Entornos soportados por la aplicación. */
export type Environment = 'local' | 'dev' | 'prod';
