import { OpenAPIHono, createRoute } from '@hono/zod-openapi';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import {
  EnvironmentSchema,
  HealthResponseSchema,
  ProblemDetailsSchema,
  type Environment,
  type ValidationIssue,
} from '@finteam/contracts';
import { ZodError } from 'zod';

export interface ApiBindings {
  APP_ENV?: string;
  APP_VERSION?: string;
  ALLOWED_ORIGINS?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_JWT_ISSUER?: string;
}

interface ApiVariables {
  requestId: string;
}

type ApiApp = OpenAPIHono<{ Bindings: ApiBindings; Variables: ApiVariables }>;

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

function getRequestId(c: ProblemContext): string {
  return c.get('requestId') ?? crypto.randomUUID();
}

interface ProblemInput {
  status: ContentfulStatusCode;
  title: string;
  detail: string;
  type?: string;
  errors?: ValidationIssue[];
}

function problemResponse(c: ProblemContext, input: ProblemInput): Response {
  const requestId = getRequestId(c);
  const body = ProblemDetailsSchema.parse({
    type: input.type ?? 'about:blank',
    title: input.title,
    status: input.status,
    detail: input.detail,
    instance: c.req.path,
    requestId,
    ...(input.errors === undefined ? {} : { errors: input.errors }),
  });

  return c.body(JSON.stringify(body), input.status, {
    'Content-Type': 'application/problem+json; charset=utf-8',
    'X-Request-Id': requestId,
  });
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

export function createApp(): ApiApp {
  const app = new OpenAPIHono<{ Bindings: ApiBindings; Variables: ApiVariables }>();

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
