import { OpenAPIHono, createRoute } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  AcceptInvitationResponseSchema,
  CreateInvitationRequestSchema,
  CreateInvitationResponseSchema,
  CreateTeamRequestSchema,
  EnvironmentSchema,
  HealthResponseSchema,
  InvitationSchema,
  MeResponseSchema,
  ProblemDetailsSchema,
  PublicInvitationSchema,
  RejectInvitationResponseSchema,
  TeamInvitationListResponseSchema,
  TeamListResponseSchema,
  TeamMemberListResponseSchema,
  TeamResponseSchema,
  UpdateMemberRoleRequestSchema,
  UpdateMemberRoleResponseSchema,
  UpdateTeamRequestSchema,
  UpdateTeamResponseSchema,
  type Environment,
  type InvitationStatus,
  type ValidationIssue,
} from '@finteam/contracts';
import { z, ZodError } from 'zod';
import { AuthConfigurationError, resolveAuthConfig } from './auth/config';
import { JwksStore, JwksUnavailableError } from './auth/jwks';
import {
  AUTH_ERROR_CODES,
  extractBearerToken,
  verifyJwt,
  type AuthErrorCode,
  type VerifiedJwtClaims,
} from './auth/jwt';
import {
  acceptInvitation,
  cancelInvitation,
  closeTeam,
  createAnonymousDataClient,
  createInvitation,
  createTeam,
  createUserDataClient,
  DataConfigurationError,
  DataRequestError,
  DataResponseError,
  DataSubrequestLimitError,
  DataUnavailableError,
  getMyProfile,
  getPublicInvitation,
  leaveTeam,
  listMyTeams,
  listTeamInvitations,
  listTeamMembers,
  rejectInvitation,
  removeTeamMember,
  renameTeam,
  resolveDataConfig,
  updateMemberRole,
  type DataClient,
} from './data';
import {
  generateInvitationToken,
  hashInvitationToken,
  invitationExpiresAt,
  isValidInvitationToken,
} from './invitations/token';

/**
 * Entorno del módulo HTTP. Solo incluye la clave pública `anon`; la clave de
 * service role queda fuera y vive aislada en el módulo del cron (ADR-005).
 */
export interface ApiBindings {
  APP_ENV?: string;
  APP_VERSION?: string;
  ALLOWED_ORIGINS?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_JWT_ISSUER?: string;
}

interface ApiVariables {
  requestId: string;
  auth: VerifiedJwtClaims;
  accessToken: string;
  data: DataClient;
  publicData: DataClient;
}

type ApiApp = OpenAPIHono<{ Bindings: ApiBindings; Variables: ApiVariables }>;
type ApiMiddleware = MiddlewareHandler<{ Bindings: ApiBindings; Variables: ApiVariables }>;

export type DataClientFactory = (context: {
  readonly env: ApiBindings;
  readonly accessToken: string;
  readonly fetchFn: typeof fetch;
}) => DataClient;

export type PublicDataClientFactory = (context: {
  readonly env: ApiBindings;
  readonly fetchFn: typeof fetch;
}) => DataClient;

export interface CreateAppOptions {
  readonly fetchFn?: typeof fetch;
  readonly now?: () => number;
  readonly jwksCacheTtlMs?: number;
  readonly unknownKidCooldownMs?: number;
  /** Solo para pruebas: sustituye la creación del cliente de datos por petición. */
  readonly createDataClient?: DataClientFactory;
  /** Solo para pruebas: sustituye el cliente público con clave `anon`. */
  readonly createPublicDataClient?: PublicDataClientFactory;
}

interface ProblemContext {
  req: { path: string };
  get(key: 'requestId'): string | undefined;
  body(data: string, status: ContentfulStatusCode, headers: Record<string, string>): Response;
}

const API_VERSION = '0.1.0';
const DEFAULT_ALLOWED_ORIGINS = 'http://localhost:4200,http://127.0.0.1:4200';
const ALLOWED_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
const ALLOWED_HEADERS = 'Content-Type, Authorization, X-Request-Id';

function resolveEnvironment(value: string | undefined): Environment {
  const parsed = EnvironmentSchema.safeParse(value);
  return parsed.success ? parsed.data : 'local';
}

function getAllowedOrigins(bindings: ApiBindings): string[] {
  return (bindings.ALLOWED_ORIGINS ?? DEFAULT_ALLOWED_ORIGINS)
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

function getInvitationLinkBase(env: ApiBindings): string {
  // El enlace apunta al Shell del entorno; ALLOWED_ORIGINS ya contiene su URL.
  return (getAllowedOrigins(env)[0] ?? 'http://localhost:4200').replace(/\/+$/, '');
}

function getRequestId(c: ProblemContext): string {
  return c.get('requestId') ?? crypto.randomUUID();
}

interface ProblemInput {
  status: ContentfulStatusCode;
  title: string;
  detail: string;
  type?: string;
  code?: string;
  maskedEmail?: string;
  errors?: ValidationIssue[];
  headers?: Record<string, string>;
  instance?: string;
}

const REDACTED_PUBLIC_INVITATION_INSTANCE = '/api/v1/invitations/{token}';
const MASKED_EMAIL_PATTERN = /^[^*@\s]\*{3}@[^@\s]+$/;

/**
 * El token de una invitación viaja en la ruta. Ninguna respuesta de error
 * debe devolverlo en `instance`; se sustituye por la plantilla de la ruta.
 */
function getProblemInstance(path: string): string {
  if (path === '/api/v1/invitations' || path.startsWith('/api/v1/invitations/')) {
    return REDACTED_PUBLIC_INVITATION_INSTANCE;
  }
  return path;
}

function buildProblemBody(c: ProblemContext, input: ProblemInput, requestId: string) {
  return ProblemDetailsSchema.parse({
    type: input.type ?? 'about:blank',
    title: input.title,
    status: input.status,
    detail: input.detail,
    instance: input.instance ?? getProblemInstance(c.req.path),
    requestId,
    ...(input.code === undefined ? {} : { code: input.code }),
    ...(input.maskedEmail === undefined ? {} : { maskedEmail: input.maskedEmail }),
    ...(input.errors === undefined ? {} : { errors: input.errors }),
  });
}

function problemResponse(c: ProblemContext, input: ProblemInput): Response {
  const requestId = getRequestId(c);
  const body = buildProblemBody(c, input, requestId);

  return c.body(JSON.stringify(body), input.status, {
    ...input.headers,
    'Content-Type': 'application/problem+json; charset=utf-8',
    'X-Request-Id': requestId,
  });
}

function unauthorizedResponse(c: ProblemContext, code: AuthErrorCode): Response {
  const isExpired = code === AUTH_ERROR_CODES.expired;
  const isMissing = code === AUTH_ERROR_CODES.missing;

  return problemResponse(c, {
    status: 401,
    title: isExpired ? 'Token expirado' : 'No autenticado',
    detail: isExpired
      ? 'El token de acceso ha expirado.'
      : isMissing
        ? 'La solicitud requiere un token de acceso.'
        : 'El token de acceso no es válido.',
    code,
    headers: { 'WWW-Authenticate': 'Bearer' },
  });
}

interface AuthLogEntry {
  readonly requestId: string;
  readonly outcome: string;
  readonly durationMs: number;
}

function logAuthVerification(entry: AuthLogEntry): void {
  console.info('auth.verify', {
    event: 'auth.verify',
    requestId: entry.requestId,
    outcome: entry.outcome,
    durationMs: entry.durationMs,
  });
}

function createAuthMiddleware(
  options: CreateAppOptions,
  getJwksStore: (jwksUrl: string) => JwksStore,
): ApiMiddleware {
  const now = options.now ?? (() => Date.now());

  return async (c, next) => {
    const requestId = getRequestId(c);
    const startedAt = performance.now();
    const finish = (outcome: string): void => {
      const durationMs = Math.round((performance.now() - startedAt) * 1000) / 1000;
      logAuthVerification({ requestId, outcome, durationMs });
    };

    let config;
    try {
      config = resolveAuthConfig(c.env);
    } catch (error) {
      if (!(error instanceof AuthConfigurationError)) {
        throw error;
      }
      finish('configuracion_invalida');
      console.error('Configuración de autenticación incompleta', {
        requestId,
        event: 'auth.config',
      });
      return problemResponse(c, {
        status: 500,
        title: 'Error interno',
        detail: 'Se produjo un error interno. Inténtalo más tarde.',
      });
    }

    const token = extractBearerToken(c.req.header('Authorization'));
    if (!token) {
      finish(AUTH_ERROR_CODES.missing);
      return unauthorizedResponse(c, AUTH_ERROR_CODES.missing);
    }

    let result;
    try {
      const jwksStore = getJwksStore(config.jwksUrl);
      result = await verifyJwt(token, {
        issuer: config.issuer,
        jwksStore,
        nowMs: now(),
      });
    } catch (error) {
      if (!(error instanceof JwksUnavailableError)) {
        throw error;
      }
      finish('jwks_no_disponible');
      console.error('No se pudo verificar el JWT por un problema con el JWKS', {
        requestId,
        event: 'auth.jwks',
      });
      return problemResponse(c, {
        status: 503,
        title: 'Autenticación no disponible',
        detail: 'No se pudo verificar la identidad en este momento. Inténtalo más tarde.',
        code: 'autenticacion_no_disponible',
      });
    }

    if (!result.ok) {
      finish(result.code);
      return unauthorizedResponse(c, result.code);
    }

    finish('ok');
    c.set('auth', result.claims);
    c.set('accessToken', token);
    return next();
  };
}

function createDataClientMiddleware(
  options: CreateAppOptions,
  fetchFn: typeof fetch,
): ApiMiddleware {
  return async (c, next) => {
    const accessToken = c.get('accessToken');
    let data: DataClient;

    if (options.createDataClient) {
      data = options.createDataClient({ env: c.env, accessToken, fetchFn });
    } else {
      try {
        const config = resolveDataConfig(c.env);
        data = createUserDataClient(config, accessToken, { fetchFn });
      } catch (error) {
        if (!(error instanceof DataConfigurationError)) {
          throw error;
        }
        console.error('Configuración de datos incompleta', {
          requestId: getRequestId(c),
          event: 'data.config',
        });
        return problemResponse(c, {
          status: 500,
          title: 'Error interno',
          detail: 'Se produjo un error interno. Inténtalo más tarde.',
        });
      }
    }

    c.set('data', data);
    return next();
  };
}

function createPublicDataClientMiddleware(
  options: CreateAppOptions,
  fetchFn: typeof fetch,
): ApiMiddleware {
  return async (c, next) => {
    let data: DataClient;

    if (options.createPublicDataClient) {
      data = options.createPublicDataClient({ env: c.env, fetchFn });
    } else {
      try {
        const config = resolveDataConfig(c.env);
        data = createAnonymousDataClient(config, { fetchFn });
      } catch (error) {
        if (!(error instanceof DataConfigurationError)) {
          throw error;
        }
        console.error('Configuración de datos incompleta', {
          requestId: getRequestId(c),
          event: 'data.config',
        });
        return problemResponse(c, {
          status: 500,
          title: 'Error interno',
          detail: 'Se produjo un error interno. Inténtalo más tarde.',
        });
      }
    }

    c.set('publicData', data);
    return next();
  };
}

function formatZodIssues(error: ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map((segment) => String(segment)).join('.') || '(root)',
    message: issue.message,
  }));
}

const problemContent = {
  'application/problem+json': {
    schema: ProblemDetailsSchema,
  },
} as const;

const healthRoute = createRoute({
  method: 'get',
  path: '/api/v1/health',
  tags: ['Salud'],
  summary: 'Estado de la API',
  description: 'Devuelve el estado, la versión, el entorno y la hora actual del servidor.',
  responses: {
    200: {
      description: 'La API está operativa.',
      content: {
        'application/json': {
          schema: HealthResponseSchema,
        },
      },
    },
    403: {
      description: 'Origen CORS no permitido.',
      content: problemContent,
    },
    500: {
      description: 'Error interno sin detalles.',
      content: problemContent,
    },
  },
});

const meRoute = createRoute({
  method: 'get',
  path: '/api/v1/me',
  tags: ['Perfil'],
  summary: 'Perfil del usuario autenticado',
  description:
    'Identifica al usuario a partir del JWT de Supabase Auth y devuelve su perfil básico consultado en Supabase con su propio JWT (RLS).',
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Perfil del usuario autenticado.',
      content: {
        'application/json': {
          schema: MeResponseSchema,
        },
      },
    },
    401: {
      description: 'Token ausente, inválido o expirado.',
      content: problemContent,
    },
    403: {
      description: 'Origen CORS no permitido.',
      content: problemContent,
    },
    503: {
      description: 'No se pudo verificar el token o acceder a los datos en este momento.',
      content: problemContent,
    },
    500: {
      description: 'Error interno sin detalles.',
      content: problemContent,
    },
  },
});

const myTeamsRoute = createRoute({
  method: 'get',
  path: '/api/v1/me/teams',
  tags: ['Equipos'],
  summary: 'Mis equipos activos',
  description:
    'Devuelve los equipos ACTIVOS donde el usuario autenticado es integrante ACTIVO, junto con su rol. RLS filtra las filas con el JWT del usuario.',
  security: [{ bearerAuth: [] }],
  responses: {
    200: {
      description: 'Equipos activos del usuario con su rol.',
      content: {
        'application/json': {
          schema: TeamListResponseSchema,
        },
      },
    },
    401: {
      description: 'Token ausente, inválido o expirado.',
      content: problemContent,
    },
    403: {
      description: 'Origen CORS no permitido.',
      content: problemContent,
    },
    503: {
      description: 'No se pudo verificar el token o acceder a los datos en este momento.',
      content: problemContent,
    },
    500: {
      description: 'Error interno sin detalles.',
      content: problemContent,
    },
  },
});

const createTeamRoute = createRoute({
  method: 'post',
  path: '/api/v1/teams',
  tags: ['Equipos'],
  summary: 'Crear equipo',
  description:
    'Crea un equipo ACTIVO y la membresía ADMIN del usuario autenticado en una sola transacción. Valida el nombre (3 a 60 caracteres tras recortar) y el límite de 5 equipos activos creados por el usuario.',
  security: [{ bearerAuth: [] }],
  request: {
    body: {
      required: true,
      content: {
        'application/json': {
          schema: CreateTeamRequestSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Equipo creado con la membresía ADMIN del creador.',
      content: {
        'application/json': {
          schema: TeamResponseSchema,
        },
      },
    },
    400: {
      description: 'Nombre vacío o fuera de 3 a 60 caracteres tras recortar.',
      content: problemContent,
    },
    401: {
      description: 'Token ausente, inválido o expirado.',
      content: problemContent,
    },
    403: {
      description: 'Origen CORS no permitido.',
      content: problemContent,
    },
    409: {
      description: 'El usuario ya creó 5 equipos activos (código limite_equipos).',
      content: problemContent,
    },
    503: {
      description: 'No se pudo verificar el token o acceder a los datos en este momento.',
      content: problemContent,
    },
    500: {
      description: 'Error interno sin detalles.',
      content: problemContent,
    },
  },
});

const TeamParamsSchema = z.object({
  id: z.uuid(),
});

const updateTeamRoute = createRoute({
  method: 'patch',
  path: '/api/v1/teams/{id}',
  tags: ['Equipos'],
  summary: 'Renombrar o cerrar un equipo',
  description:
    'Permite a un administrador activo renombrar el equipo (3 a 60 caracteres tras recortar) o cerrarlo de forma irreversible enviando status CERRADO y el nombre actual como confirmación. Al cerrar, las invitaciones PENDIENTE pasan a CANCELADA y el equipo deja de aparecer en GET /me/teams conservando sus datos. Un no administrador recibe 403, un usuario ajeno 404 y un equipo cerrado 409 equipo_cerrado.',
  security: [{ bearerAuth: [] }],
  request: {
    params: TeamParamsSchema,
    body: {
      required: true,
      content: {
        'application/json': {
          schema: UpdateTeamRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Equipo renombrado o cerrado.',
      content: {
        'application/json': {
          schema: UpdateTeamResponseSchema,
        },
      },
    },
    400: {
      description:
        'Identificador o cuerpo inválidos, nombre fuera de 3 a 60 caracteres (nombre_invalido) o confirmación que no coincide (confirmacion_invalida).',
      content: problemContent,
    },
    401: {
      description: 'Token ausente, inválido o expirado.',
      content: problemContent,
    },
    403: {
      description: 'Origen CORS no permitido o el usuario no es administrador del equipo.',
      content: problemContent,
    },
    404: {
      description: 'El equipo no existe o el usuario no es integrante activo.',
      content: problemContent,
    },
    409: {
      description: 'El equipo está cerrado (código equipo_cerrado).',
      content: problemContent,
    },
    503: {
      description: 'No se pudo verificar el token o acceder a los datos en este momento.',
      content: problemContent,
    },
    500: {
      description: 'Error interno sin detalles.',
      content: problemContent,
    },
  },
});

const teamMembersRoute = createRoute({
  method: 'get',
  path: '/api/v1/teams/{id}/members',
  tags: ['Equipos'],
  summary: 'Integrantes de un equipo',
  description:
    'Devuelve los integrantes ACTIVOS del equipo con nombre, correo, avatar, rol y fecha de ingreso, con los administradores primero. Un usuario que no es integrante recibe 404.',
  security: [{ bearerAuth: [] }],
  request: {
    params: TeamParamsSchema,
  },
  responses: {
    200: {
      description: 'Integrantes activos del equipo, con los administradores primero.',
      content: {
        'application/json': {
          schema: TeamMemberListResponseSchema,
        },
      },
    },
    400: {
      description: 'Identificador de equipo inválido.',
      content: problemContent,
    },
    401: {
      description: 'Token ausente, inválido o expirado.',
      content: problemContent,
    },
    403: {
      description: 'Origen CORS no permitido.',
      content: problemContent,
    },
    404: {
      description: 'El equipo no existe o el usuario no es integrante activo.',
      content: problemContent,
    },
    503: {
      description: 'No se pudo verificar el token o acceder a los datos en este momento.',
      content: problemContent,
    },
    500: {
      description: 'Error interno sin detalles.',
      content: problemContent,
    },
  },
});

const TeamMemberParamsSchema = TeamParamsSchema.extend({
  userId: z.uuid(),
});

const updateTeamMemberRoleRoute = createRoute({
  method: 'patch',
  path: '/api/v1/teams/{id}/members/{userId}',
  tags: ['Equipos'],
  summary: 'Cambiar el rol de un integrante',
  description:
    'Permite a un administrador activo cambiar el rol de otro integrante activo o el suyo propio entre ADMIN e INTEGRANTE. Un rol inválido responde 400, un no administrador 403, un usuario que no es integrante activo 404 y si el cambio dejara al equipo sin administradores responde 409 ultimo_administrador.',
  security: [{ bearerAuth: [] }],
  request: {
    params: TeamMemberParamsSchema,
    body: {
      required: true,
      content: {
        'application/json': {
          schema: UpdateMemberRoleRequestSchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Integrante actualizado con su nuevo rol.',
      content: {
        'application/json': {
          schema: UpdateMemberRoleResponseSchema,
        },
      },
    },
    400: {
      description: 'Identificador o rol inválido.',
      content: problemContent,
    },
    401: {
      description: 'Token ausente, inválido o expirado.',
      content: problemContent,
    },
    403: {
      description: 'Origen CORS no permitido o el usuario no es administrador del equipo.',
      content: problemContent,
    },
    404: {
      description: 'El equipo o el integrante no existen, o el usuario no tiene acceso.',
      content: problemContent,
    },
    409: {
      description: 'El cambio dejaría al equipo sin administradores o el equipo está cerrado.',
      content: problemContent,
    },
    503: {
      description: 'No se pudo verificar el token o acceder a los datos en este momento.',
      content: problemContent,
    },
    500: {
      description: 'Error interno sin detalles.',
      content: problemContent,
    },
  },
});

const deleteTeamMemberRoute = createRoute({
  method: 'delete',
  path: '/api/v1/teams/{id}/members/{userId}',
  tags: ['Equipos'],
  summary: 'Retirar a un integrante o abandonar el equipo',
  description:
    'Retira de inmediato a un integrante activo del equipo: su membresía pasa a RETIRADO con fecha de retiro y pierde el acceso, conservando su historial. Si el identificador coincide con el del usuario autenticado, abandona el equipo por su propia voluntad sin requerir rol ADMIN. Un no administrador que intenta retirar a otra persona recibe 403, un usuario ajeno o un integrante no activo 404 y si la operación dejara al equipo sin administradores responde 409 ultimo_administrador (sugiriendo nombrar a otro administrador o cerrar el equipo). La respuesta 204 no tiene cuerpo.',
  security: [{ bearerAuth: [] }],
  request: {
    params: TeamMemberParamsSchema,
  },
  responses: {
    204: {
      description: 'Integrante retirado o equipo abandonado; la respuesta no tiene cuerpo.',
    },
    400: {
      description: 'Identificador de equipo o de integrante inválido.',
      content: problemContent,
    },
    401: {
      description: 'Token ausente, inválido o expirado.',
      content: problemContent,
    },
    403: {
      description: 'Origen CORS no permitido o un no administrador intenta retirar a otra persona.',
      content: problemContent,
    },
    404: {
      description: 'El equipo o el integrante no existen, o el usuario no tiene acceso.',
      content: problemContent,
    },
    409: {
      description:
        'La operación dejaría al equipo sin administradores (ultimo_administrador) o el equipo está cerrado (equipo_cerrado).',
      content: problemContent,
    },
    503: {
      description: 'No se pudo verificar el token o acceder a los datos en este momento.',
      content: problemContent,
    },
    500: {
      description: 'Error interno sin detalles.',
      content: problemContent,
    },
  },
});

const createInvitationRoute = createRoute({
  method: 'post',
  path: '/api/v1/teams/{id}/invitations',
  tags: ['Equipos'],
  summary: 'Generar invitación por enlace',
  description:
    'Crea una invitación PENDIENTE con vencimiento a 7 días y devuelve el enlace una sola vez. El token aleatorio de 256 bits se genera en el servidor y en la base solo se guarda su hash SHA-256. Solo un administrador activo puede invitar; valida el correo (recortado y en minúsculas), que no sea integrante activo, que no exista una invitación pendiente vigente y el límite de 20 integrantes activos más pendientes.',
  security: [{ bearerAuth: [] }],
  request: {
    params: TeamParamsSchema,
    body: {
      required: true,
      content: {
        'application/json': {
          schema: CreateInvitationRequestSchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Invitación creada; incluye el enlace con el token una sola vez.',
      content: {
        'application/json': {
          schema: CreateInvitationResponseSchema,
        },
      },
    },
    400: {
      description: 'Identificador de equipo o correo inválidos.',
      content: problemContent,
    },
    401: {
      description: 'Token ausente, inválido o expirado.',
      content: problemContent,
    },
    403: {
      description: 'Origen CORS no permitido o el usuario no es administrador del equipo.',
      content: problemContent,
    },
    404: {
      description: 'El equipo no existe o el usuario no es integrante activo.',
      content: problemContent,
    },
    409: {
      description:
        'Conflicto de dominio: ya_es_integrante, invitacion_pendiente, limite_integrantes o equipo_cerrado.',
      content: problemContent,
    },
    503: {
      description: 'No se pudo verificar el token o acceder a los datos en este momento.',
      content: problemContent,
    },
    500: {
      description: 'Error interno sin detalles.',
      content: problemContent,
    },
  },
});

const listInvitationsRoute = createRoute({
  method: 'get',
  path: '/api/v1/teams/{id}/invitations',
  tags: ['Equipos'],
  summary: 'Listar invitaciones del equipo',
  description:
    'Devuelve las invitaciones del equipo con correo, estado, quién invitó, fecha de creación y vencimiento. Solo un administrador activo puede consultarlas; las invitaciones PENDIENTES vencidas se muestran como EXPIRADA. Un no administrador recibe 403 y un usuario ajeno 404.',
  security: [{ bearerAuth: [] }],
  request: {
    params: TeamParamsSchema,
  },
  responses: {
    200: {
      description: 'Invitaciones del equipo.',
      content: {
        'application/json': {
          schema: TeamInvitationListResponseSchema,
        },
      },
    },
    400: {
      description: 'Identificador de equipo inválido.',
      content: problemContent,
    },
    401: {
      description: 'Token ausente, inválido o expirado.',
      content: problemContent,
    },
    403: {
      description: 'Origen CORS no permitido o el usuario no es administrador del equipo.',
      content: problemContent,
    },
    404: {
      description: 'El equipo no existe o el usuario no es integrante activo.',
      content: problemContent,
    },
    503: {
      description: 'No se pudo verificar el token o acceder a los datos en este momento.',
      content: problemContent,
    },
    500: {
      description: 'Error interno sin detalles.',
      content: problemContent,
    },
  },
});

const InvitationParamsSchema = TeamParamsSchema.extend({
  invitationId: z.uuid(),
});

const cancelInvitationRoute = createRoute({
  method: 'delete',
  path: '/api/v1/teams/{id}/invitations/{invitationId}',
  tags: ['Equipos'],
  summary: 'Cancelar invitación',
  description:
    'Cancela una invitación PENDIENTE vigente y la pasa a CANCELADA, de modo que su enlace deja de funcionar de inmediato. Solo un administrador activo puede cancelar; una invitación ya aceptada, rechazada, cancelada o vencida responde 409.',
  security: [{ bearerAuth: [] }],
  request: {
    params: InvitationParamsSchema,
  },
  responses: {
    200: {
      description: 'Invitación cancelada.',
      content: {
        'application/json': {
          schema: InvitationSchema,
        },
      },
    },
    400: {
      description: 'Identificador de equipo o invitación inválido.',
      content: problemContent,
    },
    401: {
      description: 'Token ausente, inválido o expirado.',
      content: problemContent,
    },
    403: {
      description: 'Origen CORS no permitido o el usuario no es administrador del equipo.',
      content: problemContent,
    },
    404: {
      description: 'El equipo o la invitación no existen, o el usuario no tiene acceso.',
      content: problemContent,
    },
    409: {
      description:
        'La invitación no está pendiente o vigente, o el equipo está cerrado (invitacion_no_pendiente, equipo_cerrado).',
      content: problemContent,
    },
    503: {
      description: 'No se pudo verificar el token o acceder a los datos en este momento.',
      content: problemContent,
    },
    500: {
      description: 'Error interno sin detalles.',
      content: problemContent,
    },
  },
});

const PublicInvitationParamsSchema = z.object({
  token: z.string().min(1),
});

const INVITATION_GONE_CODES: Record<Exclude<InvitationStatus, 'PENDIENTE'>, string> = {
  EXPIRADA: 'invitacion_expirada',
  CANCELADA: 'invitacion_cancelada',
  ACEPTADA: 'invitacion_aceptada',
  RECHAZADA: 'invitacion_rechazada',
};

const INVITATION_GONE_DETAILS: Readonly<Record<string, string>> = {
  invitacion_expirada: 'La invitación expiró y ya no está disponible.',
  invitacion_cancelada: 'La invitación fue cancelada y ya no está disponible.',
  invitacion_aceptada: 'La invitación ya fue aceptada.',
  invitacion_rechazada: 'La invitación ya fue rechazada.',
};

const publicInvitationRoute = createRoute({
  method: 'get',
  path: '/api/v1/invitations/{token}',
  tags: ['Invitaciones'],
  summary: 'Consultar una invitación por enlace',
  description:
    'Devuelve el resumen público mínimo de una invitación PENDIENTE: nombre del equipo, nombre de quien invita, correo enmascarado y estado. No requiere sesión. Un token inválido o inexistente responde 404; una invitación vencida, cancelada, aceptada o rechazada responde 410 con su estado. El token nunca se registra en logs ni en la respuesta.',
  request: {
    params: PublicInvitationParamsSchema,
  },
  responses: {
    200: {
      description: 'Resumen público de la invitación pendiente.',
      content: {
        'application/json': {
          schema: PublicInvitationSchema,
        },
      },
    },
    404: {
      description: 'El token no tiene un formato válido o la invitación no existe.',
      content: problemContent,
    },
    410: {
      description:
        'La invitación existe pero está EXPIRADA, CANCELADA, ACEPTADA o RECHAZADA (código de estado en `code` y `detail`).',
      content: problemContent,
    },
    500: {
      description: 'Error interno sin detalles.',
      content: problemContent,
    },
    503: {
      description: 'No se pudo acceder a los datos en este momento.',
      content: problemContent,
    },
  },
});

const acceptInvitationRoute = createRoute({
  method: 'post',
  path: '/api/v1/invitations/{token}/accept',
  tags: ['Invitaciones'],
  summary: 'Aceptar una invitación por enlace',
  description:
    'Acepta una invitación PENDIENTE vigente cuyo correo coincide de forma exacta con el correo verificado del usuario autenticado. Marca la invitación ACEPTADA y crea o reactiva la membresía ACTIVA con rol INTEGRANTE; la operación es idempotente. Un correo distinto responde 403 correo_no_coincide con el correo esperado enmascarado; una invitación vencida, cancelada o ya respondida responde 410; un equipo cerrado o el límite de 20 integrantes responde 409.',
  security: [{ bearerAuth: [] }],
  request: {
    params: PublicInvitationParamsSchema,
  },
  responses: {
    200: {
      description: 'Invitación aceptada y equipo activo con la membresía del usuario.',
      content: {
        'application/json': {
          schema: AcceptInvitationResponseSchema,
        },
      },
    },
    401: {
      description: 'Token ausente, inválido o expirado.',
      content: problemContent,
    },
    403: {
      description:
        'Origen CORS no permitido, correo no verificado o correo distinto al invitado (correo_no_coincide).',
      content: problemContent,
    },
    404: {
      description: 'El token no tiene un formato válido o la invitación no existe.',
      content: problemContent,
    },
    409: {
      description: 'El equipo está cerrado o se alcanzó el límite de integrantes.',
      content: problemContent,
    },
    410: {
      description: 'La invitación expiró, fue cancelada o ya fue aceptada o rechazada.',
      content: problemContent,
    },
    503: {
      description: 'No se pudo verificar el token o acceder a los datos en este momento.',
      content: problemContent,
    },
    500: {
      description: 'Error interno sin detalles.',
      content: problemContent,
    },
  },
});

const rejectInvitationRoute = createRoute({
  method: 'post',
  path: '/api/v1/invitations/{token}/reject',
  tags: ['Invitaciones'],
  summary: 'Rechazar una invitación por enlace',
  description:
    'Rechaza una invitación PENDIENTE vigente cuyo correo coincide de forma exacta con el correo verificado del usuario autenticado. Marca la invitación RECHAZADA sin crear membresía; la operación es idempotente. Un correo distinto responde 403 correo_no_coincide con el correo esperado enmascarado; una invitación vencida, cancelada o ya aceptada responde 410 y un equipo cerrado 409.',
  security: [{ bearerAuth: [] }],
  request: {
    params: PublicInvitationParamsSchema,
  },
  responses: {
    200: {
      description: 'Invitación rechazada.',
      content: {
        'application/json': {
          schema: RejectInvitationResponseSchema,
        },
      },
    },
    401: {
      description: 'Token ausente, inválido o expirado.',
      content: problemContent,
    },
    403: {
      description:
        'Origen CORS no permitido, correo no verificado o correo distinto al invitado (correo_no_coincide).',
      content: problemContent,
    },
    404: {
      description: 'El token no tiene un formato válido o la invitación no existe.',
      content: problemContent,
    },
    409: {
      description: 'El equipo está cerrado.',
      content: problemContent,
    },
    410: {
      description: 'La invitación expiró, fue cancelada o ya fue aceptada.',
      content: problemContent,
    },
    503: {
      description: 'No se pudo verificar el token o acceder a los datos en este momento.',
      content: problemContent,
    },
    500: {
      description: 'Error interno sin detalles.',
      content: problemContent,
    },
  },
});

function createEndpointMetricsMiddleware(endpoint: string): ApiMiddleware {
  return async (c, next) => {
    const requestId = getRequestId(c);
    const startedAt = performance.now();
    let status = 500;
    try {
      await next();
      status = c.res.status;
    } finally {
      const durationMs = Math.round((performance.now() - startedAt) * 1000) / 1000;
      console.info('http.request', {
        event: 'http.request',
        requestId,
        method: c.req.method,
        endpoint,
        status,
        durationMs,
      });
    }
  };
}

export function createApp(options: CreateAppOptions = {}): ApiApp {
  const app = new OpenAPIHono<{ Bindings: ApiBindings; Variables: ApiVariables }>({
    defaultHook: (result, c) => {
      if (!result.success) {
        return problemResponse(c, {
          status: 400,
          title: 'Solicitud inválida',
          detail: 'La solicitud contiene datos inválidos.',
          errors: formatZodIssues(result.error),
        });
      }
      return;
    },
  });
  app.openAPIRegistry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
    description: 'JWT de Supabase Auth verificado con JWKS (ES256).',
  });
  const now = options.now ?? (() => Date.now());
  const fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
  const jwksStores = new Map<string, JwksStore>();
  const getJwksStore = (jwksUrl: string): JwksStore => {
    const existing = jwksStores.get(jwksUrl);
    if (existing) {
      return existing;
    }
    const store = new JwksStore(jwksUrl, {
      fetchFn,
      now,
      ...(options.jwksCacheTtlMs === undefined ? {} : { ttlMs: options.jwksCacheTtlMs }),
      ...(options.unknownKidCooldownMs === undefined
        ? {}
        : { unknownKidCooldownMs: options.unknownKidCooldownMs }),
    });
    jwksStores.set(jwksUrl, store);
    return store;
  };

  app.use('*', async (c, next) => {
    const requestId = crypto.randomUUID();
    c.set('requestId', requestId);
    await next();
    c.header('X-Request-Id', requestId);
  });

  app.use('*', async (c, next) => {
    const origin = c.req.header('Origin');
    c.header('Vary', 'Origin');

    if (origin === undefined) {
      await next();
      return;
    }

    if (!getAllowedOrigins(c.env).includes(origin)) {
      return problemResponse(c, {
        status: 403,
        title: 'Origen no permitido',
        detail: 'El origen de la solicitud no está permitido para este entorno.',
      });
    }

    c.header('Access-Control-Allow-Origin', origin);

    if (c.req.method === 'OPTIONS') {
      c.header('Access-Control-Allow-Methods', ALLOWED_METHODS);
      c.header('Access-Control-Allow-Headers', ALLOWED_HEADERS);
      c.header('Access-Control-Max-Age', '600');
      return c.body(null, 204);
    }

    await next();
    return;
  });

  app.openapi(healthRoute, (c) => {
    const payload = HealthResponseSchema.parse({
      status: 'ok',
      version: c.env.APP_VERSION ?? API_VERSION,
      env: resolveEnvironment(c.env.APP_ENV),
      time: new Date().toISOString(),
    });

    return c.json(payload, 200);
  });

  const authenticate = createAuthMiddleware(options, getJwksStore);
  const withDataClient = createDataClientMiddleware(options, fetchFn);
  const withPublicDataClient = createPublicDataClientMiddleware(options, fetchFn);
  // Medida de CPU por petición (duración registrada en Workers Logs) para los
  // endpoints nuevos de US-1.6; se envuelve también la autenticación.
  app.use('/api/v1/me/teams', createEndpointMetricsMiddleware('/api/v1/me/teams'));
  app.use('/api/v1/teams', createEndpointMetricsMiddleware('/api/v1/teams'));
  app.use('/api/v1/teams/:id', createEndpointMetricsMiddleware('/api/v1/teams/:id'));
  app.use(
    '/api/v1/teams/:id/members',
    createEndpointMetricsMiddleware('/api/v1/teams/:id/members'),
  );
  app.use(
    '/api/v1/teams/:id/members/:userId',
    createEndpointMetricsMiddleware('/api/v1/teams/:id/members/:userId'),
  );
  app.use(
    '/api/v1/teams/:id/invitations',
    createEndpointMetricsMiddleware('/api/v1/teams/:id/invitations'),
  );
  app.use(
    '/api/v1/teams/:id/invitations/:invitationId',
    createEndpointMetricsMiddleware('/api/v1/teams/:id/invitations/:invitationId'),
  );
  // El patrón con `/*` también cubre `/api/v1/me`; registrar ambos duplicaría
  // la verificación del JWT y la creación del cliente de datos por petición.
  app.use('/api/v1/me/*', authenticate);
  app.use('/api/v1/me/*', withDataClient);
  app.use('/api/v1/teams/*', authenticate);
  app.use('/api/v1/teams/*', withDataClient);
  // La consulta pública no exige sesión y usa un cliente con la clave `anon`
  // sin JWT de usuario; nunca debe pasar por la autenticación JWT.
  app.use('/api/v1/invitations/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    await next();
  });
  app.use(
    '/api/v1/invitations/:token',
    createEndpointMetricsMiddleware('/api/v1/invitations/:token'),
  );
  app.use(
    '/api/v1/invitations/:token/accept',
    createEndpointMetricsMiddleware('/api/v1/invitations/:token/accept'),
  );
  app.use(
    '/api/v1/invitations/:token/reject',
    createEndpointMetricsMiddleware('/api/v1/invitations/:token/reject'),
  );
  app.use('/api/v1/invitations/:token', withPublicDataClient);
  app.use('/api/v1/invitations/:token/accept', authenticate);
  app.use('/api/v1/invitations/:token/accept', withDataClient);
  app.use('/api/v1/invitations/:token/reject', authenticate);
  app.use('/api/v1/invitations/:token/reject', withDataClient);

  app.openapi(meRoute, async (c) => {
    const claims = c.get('auth');
    const profile = await getMyProfile(c.get('data'), claims.sub);
    const payload = MeResponseSchema.parse(
      profile ?? {
        id: claims.sub,
        name: claims.name,
        email: claims.email,
        avatar: claims.avatar,
      },
    );
    c.header('Cache-Control', 'no-store');
    return c.json(payload, 200);
  });

  app.openapi(myTeamsRoute, async (c) => {
    const claims = c.get('auth');
    const teams = await listMyTeams(c.get('data'), claims.sub);
    const payload = TeamListResponseSchema.parse(teams);
    c.header('Cache-Control', 'no-store');
    return c.json(payload, 200);
  });

  app.openapi(createTeamRoute, async (c) => {
    const { name } = c.req.valid('json');
    const team = await createTeam(c.get('data'), name);
    const payload = TeamResponseSchema.parse(team);
    c.header('Cache-Control', 'no-store');
    return c.json(payload, 201);
  });

  app.openapi(updateTeamRoute, async (c) => {
    const { id } = c.req.valid('param');
    const body = c.req.valid('json');
    const team =
      body.status === 'CERRADO'
        ? await closeTeam(c.get('data'), id, body.name)
        : await renameTeam(c.get('data'), id, body.name);
    const payload = UpdateTeamResponseSchema.parse(team);
    c.header('Cache-Control', 'no-store');
    return c.json(payload, 200);
  });

  app.openapi(createInvitationRoute, async (c) => {
    const { id } = c.req.valid('param');
    const { email } = c.req.valid('json');
    const token = generateInvitationToken();
    const tokenHash = await hashInvitationToken(token);
    const invitation = await createInvitation(c.get('data'), {
      teamId: id,
      email,
      tokenHash,
      expiresAt: invitationExpiresAt(now()),
    });
    const payload = CreateInvitationResponseSchema.parse({
      ...invitation,
      link: `${getInvitationLinkBase(c.env)}/invitar/${encodeURIComponent(token)}`,
    });
    c.header('Cache-Control', 'no-store');
    return c.json(payload, 201);
  });

  app.openapi(listInvitationsRoute, async (c) => {
    const { id } = c.req.valid('param');
    const claims = c.get('auth');
    const result = await listTeamInvitations(c.get('data'), id, claims.sub, now());
    if (result.kind === 'not_found') {
      const body = buildProblemBody(
        c,
        {
          status: 404,
          title: 'No encontrado',
          detail: 'El equipo no existe o no tienes acceso a sus invitaciones.',
          code: 'equipo_no_encontrado',
        },
        getRequestId(c),
      );
      return c.json(body, 404, {
        'Content-Type': 'application/problem+json; charset=utf-8',
      });
    }
    if (result.kind === 'forbidden') {
      const body = buildProblemBody(
        c,
        {
          status: 403,
          title: 'No autorizado',
          detail: 'Solo un administrador del equipo puede ver las invitaciones.',
          code: 'no_autorizado',
        },
        getRequestId(c),
      );
      return c.json(body, 403, {
        'Content-Type': 'application/problem+json; charset=utf-8',
      });
    }
    const payload = TeamInvitationListResponseSchema.parse(result.invitations);
    c.header('Cache-Control', 'no-store');
    return c.json(payload, 200);
  });

  app.openapi(cancelInvitationRoute, async (c) => {
    const { id, invitationId } = c.req.valid('param');
    const invitation = await cancelInvitation(c.get('data'), id, invitationId);
    const payload = InvitationSchema.parse(invitation);
    c.header('Cache-Control', 'no-store');
    return c.json(payload, 200);
  });

  app.openapi(publicInvitationRoute, async (c) => {
    const { token } = c.req.valid('param');
    if (!isValidInvitationToken(token)) {
      const body = buildProblemBody(
        c,
        {
          status: 404,
          title: 'No encontrado',
          detail: 'La invitación no existe o el enlace no es válido.',
          code: 'invitacion_no_encontrada',
        },
        getRequestId(c),
      );
      return c.json(body, 404, {
        'Content-Type': 'application/problem+json; charset=utf-8',
      });
    }

    const tokenHash = await hashInvitationToken(token);
    const result = await getPublicInvitation(c.get('publicData'), tokenHash);
    if (result.kind === 'not_found') {
      const body = buildProblemBody(
        c,
        {
          status: 404,
          title: 'No encontrado',
          detail: 'La invitación no existe o el enlace no es válido.',
          code: 'invitacion_no_encontrada',
        },
        getRequestId(c),
      );
      return c.json(body, 404, {
        'Content-Type': 'application/problem+json; charset=utf-8',
      });
    }
    if (result.kind === 'gone') {
      const body = buildProblemBody(
        c,
        {
          status: 410,
          title: 'Invitación no disponible',
          detail: `La invitación está en estado ${result.status} y ya no está disponible.`,
          code: INVITATION_GONE_CODES[result.status],
        },
        getRequestId(c),
      );
      return c.json(body, 410, {
        'Content-Type': 'application/problem+json; charset=utf-8',
      });
    }

    const payload = PublicInvitationSchema.parse(result.invitation);
    return c.json(payload, 200);
  });

  app.openapi(acceptInvitationRoute, async (c) => {
    const { token } = c.req.valid('param');
    if (!isValidInvitationToken(token)) {
      const body = buildProblemBody(
        c,
        {
          status: 404,
          title: 'No encontrado',
          detail: 'La invitación no existe o el enlace no es válido.',
          code: 'invitacion_no_encontrada',
        },
        getRequestId(c),
      );
      return c.json(body, 404, {
        'Content-Type': 'application/problem+json; charset=utf-8',
      });
    }

    const claims = c.get('auth');
    if (!claims.emailVerified) {
      const body = buildProblemBody(
        c,
        {
          status: 403,
          title: 'Correo no verificado',
          detail: 'Tu correo debe estar verificado para responder a esta invitación.',
          code: 'correo_no_verificado',
        },
        getRequestId(c),
      );
      return c.json(body, 403, {
        'Content-Type': 'application/problem+json; charset=utf-8',
      });
    }

    const tokenHash = await hashInvitationToken(token);
    const team = await acceptInvitation(c.get('data'), tokenHash);
    const payload = AcceptInvitationResponseSchema.parse({ status: 'ACEPTADA', team });
    c.header('Cache-Control', 'no-store');
    return c.json(payload, 200);
  });

  app.openapi(rejectInvitationRoute, async (c) => {
    const { token } = c.req.valid('param');
    if (!isValidInvitationToken(token)) {
      const body = buildProblemBody(
        c,
        {
          status: 404,
          title: 'No encontrado',
          detail: 'La invitación no existe o el enlace no es válido.',
          code: 'invitacion_no_encontrada',
        },
        getRequestId(c),
      );
      return c.json(body, 404, {
        'Content-Type': 'application/problem+json; charset=utf-8',
      });
    }

    const claims = c.get('auth');
    if (!claims.emailVerified) {
      const body = buildProblemBody(
        c,
        {
          status: 403,
          title: 'Correo no verificado',
          detail: 'Tu correo debe estar verificado para responder a esta invitación.',
          code: 'correo_no_verificado',
        },
        getRequestId(c),
      );
      return c.json(body, 403, {
        'Content-Type': 'application/problem+json; charset=utf-8',
      });
    }

    const tokenHash = await hashInvitationToken(token);
    const status = await rejectInvitation(c.get('data'), tokenHash);
    const payload = RejectInvitationResponseSchema.parse({ status });
    c.header('Cache-Control', 'no-store');
    return c.json(payload, 200);
  });

  app.openapi(teamMembersRoute, async (c) => {
    const { id } = c.req.valid('param');
    const members = await listTeamMembers(c.get('data'), id);
    if (!members) {
      const body = buildProblemBody(
        c,
        {
          status: 404,
          title: 'No encontrado',
          detail: 'El equipo no existe o no tienes acceso a sus integrantes.',
          code: 'equipo_no_encontrado',
        },
        getRequestId(c),
      );
      return c.json(body, 404, {
        'Content-Type': 'application/problem+json; charset=utf-8',
      });
    }
    const payload = TeamMemberListResponseSchema.parse(members);
    c.header('Cache-Control', 'no-store');
    return c.json(payload, 200);
  });

  app.openapi(updateTeamMemberRoleRoute, async (c) => {
    const { id, userId } = c.req.valid('param');
    const { role } = c.req.valid('json');
    const member = await updateMemberRole(c.get('data'), id, userId, role);
    const payload = UpdateMemberRoleResponseSchema.parse(member);
    c.header('Cache-Control', 'no-store');
    return c.json(payload, 200);
  });

  app.openapi(deleteTeamMemberRoute, async (c) => {
    const { id, userId } = c.req.valid('param');
    const claims = c.get('auth');
    if (userId.toLowerCase() === claims.sub.toLowerCase()) {
      await leaveTeam(c.get('data'), id);
    } else {
      await removeTeamMember(c.get('data'), id, userId);
    }
    c.header('Cache-Control', 'no-store');
    return c.body(null, 204);
  });

  app.notFound((c) =>
    problemResponse(c, {
      status: 404,
      title: 'No encontrado',
      detail: 'El recurso solicitado no existe.',
    }),
  );

  app.onError((error, c) => {
    if (error instanceof ZodError) {
      return problemResponse(c, {
        status: 400,
        title: 'Solicitud inválida',
        detail: 'La solicitud contiene datos inválidos.',
        errors: formatZodIssues(error),
      });
    }

    if (error instanceof SyntaxError) {
      return problemResponse(c, {
        status: 400,
        title: 'Solicitud inválida',
        detail: 'El cuerpo de la solicitud no es un JSON válido.',
      });
    }

    if (error instanceof HTTPException && error.status === 400) {
      return problemResponse(c, {
        status: 400,
        title: 'Solicitud inválida',
        detail: 'El cuerpo de la solicitud no es un JSON válido.',
      });
    }

    if (error instanceof DataRequestError) {
      if (error.reason === 'correo_no_coincide') {
        const maskedEmail =
          error.details && MASKED_EMAIL_PATTERN.test(error.details) ? error.details : undefined;
        return problemResponse(c, {
          status: 403,
          title: 'Correo no coincide',
          detail: 'La invitación fue enviada a otro correo electrónico.',
          code: 'correo_no_coincide',
          ...(maskedEmail === undefined ? {} : { maskedEmail }),
        });
      }
      const goneDetail = error.reason ? INVITATION_GONE_DETAILS[error.reason] : undefined;
      if (error.reason && goneDetail) {
        return problemResponse(c, {
          status: 410,
          title: 'Invitación no disponible',
          detail: goneDetail,
          code: error.reason,
        });
      }
      if (error.reason === 'limite_equipos') {
        return problemResponse(c, {
          status: 409,
          title: 'Límite de equipos alcanzado',
          detail: 'Ya alcanzaste el máximo de 5 equipos activos.',
          code: 'limite_equipos',
        });
      }
      if (error.reason === 'nombre_invalido') {
        return problemResponse(c, {
          status: 400,
          title: 'Solicitud inválida',
          detail: 'El nombre del equipo debe tener entre 3 y 60 caracteres.',
          code: 'nombre_invalido',
          errors: [
            {
              path: 'name',
              message: 'El nombre debe tener entre 3 y 60 caracteres.',
            },
          ],
        });
      }
      if (error.reason === 'confirmacion_invalida') {
        return problemResponse(c, {
          status: 400,
          title: 'Solicitud inválida',
          detail: 'Escribe el nombre exacto del equipo para confirmar el cierre.',
          code: 'confirmacion_invalida',
          errors: [
            {
              path: 'name',
              message: 'El nombre no coincide con el nombre actual del equipo.',
            },
          ],
        });
      }
      if (error.reason === 'no_autenticado') {
        return problemResponse(c, {
          status: 401,
          title: 'No autenticado',
          detail: 'La solicitud requiere un token de acceso.',
          code: 'no_autenticado',
          headers: { 'WWW-Authenticate': 'Bearer' },
        });
      }
      if (error.reason === 'rol_invalido') {
        return problemResponse(c, {
          status: 400,
          title: 'Solicitud inválida',
          detail: 'El rol debe ser ADMIN o INTEGRANTE.',
          code: 'rol_invalido',
          errors: [
            {
              path: 'role',
              message: 'El rol debe ser ADMIN o INTEGRANTE.',
            },
          ],
        });
      }
      if (error.reason === 'ultimo_administrador') {
        const claims = c.get('auth');
        const isLeaving =
          c.req.method === 'DELETE' &&
          claims !== undefined &&
          c.req.path.toLowerCase().endsWith(`/members/${claims.sub.toLowerCase()}`);
        return problemResponse(c, {
          status: 409,
          title: 'Último administrador',
          detail: isLeaving
            ? 'No puedes abandonar el equipo siendo el último administrador. Debes nombrar a otro administrador o cerrar el equipo.'
            : 'El equipo debe conservar al menos un administrador activo.',
          code: 'ultimo_administrador',
        });
      }
      if (error.reason === 'integrante_no_encontrado') {
        return problemResponse(c, {
          status: 404,
          title: 'No encontrado',
          detail: 'El integrante no existe o no pertenece al equipo.',
          code: 'integrante_no_encontrado',
        });
      }
      if (error.reason === 'no_autorizado') {
        return problemResponse(c, {
          status: 403,
          title: 'No autorizado',
          detail: 'Solo un administrador del equipo puede realizar esta acción.',
          code: 'no_autorizado',
        });
      }
      if (error.reason === 'equipo_no_encontrado') {
        return problemResponse(c, {
          status: 404,
          title: 'No encontrado',
          detail: 'El equipo no existe o no tienes acceso a él.',
          code: 'equipo_no_encontrado',
        });
      }
      if (error.reason === 'equipo_cerrado') {
        return problemResponse(c, {
          status: 409,
          title: 'Equipo cerrado',
          detail: 'El equipo está cerrado y no admite cambios.',
          code: 'equipo_cerrado',
        });
      }
      if (error.reason === 'ya_es_integrante') {
        return problemResponse(c, {
          status: 409,
          title: 'Ya es integrante',
          detail: 'Ese correo ya pertenece a un integrante activo del equipo.',
          code: 'ya_es_integrante',
        });
      }
      if (error.reason === 'invitacion_pendiente') {
        return problemResponse(c, {
          status: 409,
          title: 'Invitación pendiente',
          detail: 'Ya existe una invitación pendiente y vigente para ese correo.',
          code: 'invitacion_pendiente',
        });
      }
      if (error.reason === 'limite_integrantes') {
        return problemResponse(c, {
          status: 409,
          title: 'Límite de integrantes alcanzado',
          detail:
            'El equipo ya tiene el máximo de 20 integrantes activos e invitaciones pendientes.',
          code: 'limite_integrantes',
        });
      }
      if (error.reason === 'email_invalido') {
        return problemResponse(c, {
          status: 400,
          title: 'Solicitud inválida',
          detail: 'El correo no tiene un formato válido.',
          code: 'email_invalido',
          errors: [
            {
              path: 'email',
              message: 'El correo no tiene un formato válido.',
            },
          ],
        });
      }
      if (error.reason === 'invitacion_no_encontrada') {
        return problemResponse(c, {
          status: 404,
          title: 'No encontrado',
          detail: 'La invitación no existe o el enlace no es válido.',
          code: 'invitacion_no_encontrada',
        });
      }
      if (error.reason === 'invitacion_no_pendiente') {
        return problemResponse(c, {
          status: 409,
          title: 'Invitación no cancelable',
          detail: 'Solo se puede cancelar una invitación pendiente y vigente.',
          code: 'invitacion_no_pendiente',
        });
      }
      if (error.reason === 'token_invalido' || error.reason === 'expiracion_invalida') {
        return problemResponse(c, {
          status: 400,
          title: 'Solicitud inválida',
          detail: 'La invitación no tiene datos válidos.',
          code: error.reason,
        });
      }
    }

    if (
      error instanceof DataUnavailableError ||
      error instanceof DataRequestError ||
      error instanceof DataResponseError ||
      error instanceof DataSubrequestLimitError
    ) {
      const requestId = getRequestId(c);
      console.error('Fallo en el acceso a datos de Supabase', {
        requestId,
        event: 'data.request',
        name: error.name,
        ...(error instanceof DataRequestError ? { status: error.status } : {}),
      });
      return problemResponse(c, {
        status: 503,
        title: 'Servicio de datos no disponible',
        detail: 'No se pudo acceder a los datos en este momento. Inténtalo más tarde.',
        code: 'datos_no_disponibles',
      });
    }

    const requestId = getRequestId(c);
    console.error('Error no controlado en la API', {
      requestId,
      name: error.name,
      message: error.message,
    });

    return problemResponse(c, {
      status: 500,
      title: 'Error interno',
      detail: 'Se produjo un error interno. Inténtalo más tarde.',
    });
  });

  return app;
}

export function getOpenApiDocument(app: ApiApp = createApp()) {
  return app.getOpenAPI31Document({
    openapi: '3.1.0',
    info: {
      title: 'FinTeam API',
      version: API_VERSION,
      description: 'API REST de FinTeam.',
    },
  });
}
