import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';
import {
  ProblemDetailsSchema,
  type ProblemDetails,
  type ValidationIssue,
} from '@finteam/contracts';

export type ApiErrorKind = 'network' | 'timeout' | 'http' | 'invalid-response' | 'unknown';

export interface ApiErrorInit {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  readonly title: string;
  readonly detail: string;
  readonly requestId?: string;
  readonly code?: string;
  readonly maskedEmail?: string;
  readonly errors?: ValidationIssue[];
}

/** Error normalizado para todas las respuestas fallidas del cliente HTTP. */
export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status: number | null;
  readonly title: string;
  readonly detail: string;
  readonly requestId: string | undefined;
  readonly code: string | undefined;
  readonly maskedEmail: string | undefined;
  readonly errors: ValidationIssue[] | undefined;

  constructor(init: ApiErrorInit) {
    super(init.detail);
    this.name = 'ApiError';
    this.kind = init.kind;
    this.status = init.status;
    this.title = init.title;
    this.detail = init.detail;
    this.requestId = init.requestId;
    this.code = init.code;
    this.maskedEmail = init.maskedEmail;
    this.errors = init.errors;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

function parseProblemDetails(payload: unknown): ProblemDetails | undefined {
  const result = ProblemDetailsSchema.safeParse(payload);
  return result.success ? result.data : undefined;
}

function getRequestId(error: HttpErrorResponse): string | undefined {
  return error.headers.get('x-request-id') ?? undefined;
}

/**
 * Convierte cualquier fallo de transporte o contrato en un `ApiError` con un
 * mensaje apto para mostrarse en la interfaz.
 */
export function normalizeApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }

  if (error instanceof TimeoutError || (error instanceof Error && error.name === 'TimeoutError')) {
    return new ApiError({
      kind: 'timeout',
      status: null,
      title: 'Tiempo de espera agotado',
      detail: 'La API tardó demasiado en responder. Inténtalo de nuevo.',
    });
  }

  if (error instanceof HttpErrorResponse) {
    const headerRequestId = getRequestId(error);

    if (error.status === 0) {
      return new ApiError({
        kind: 'network',
        status: 0,
        title: 'Sin conexión con la API',
        detail: 'No se pudo conectar con la API. Comprueba tu conexión e inténtalo de nuevo.',
        ...(headerRequestId === undefined ? {} : { requestId: headerRequestId }),
      });
    }

    const problem = parseProblemDetails(error.error);
    if (problem) {
      return new ApiError({
        kind: 'http',
        status: problem.status,
        title: problem.title,
        detail: problem.detail,
        requestId: problem.requestId,
        ...(problem.code === undefined ? {} : { code: problem.code }),
        ...(problem.maskedEmail === undefined ? {} : { maskedEmail: problem.maskedEmail }),
        ...(problem.errors === undefined ? {} : { errors: problem.errors }),
      });
    }

    return new ApiError({
      kind: 'http',
      status: error.status,
      title: 'Error de la API',
      detail: `La API respondió con un error inesperado (${error.status}).`,
      ...(headerRequestId === undefined ? {} : { requestId: headerRequestId }),
    });
  }

  return new ApiError({
    kind: 'unknown',
    status: null,
    title: 'Error inesperado',
    detail: 'Ocurrió un error inesperado al comunicarse con la API.',
  });
}
