import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';
import {
  HealthResponseSchema,
  ProblemDetailsSchema,
  type ProblemDetails,
} from '@finteam/contracts';
import { createApp, getOpenApiDocument, type ApiBindings } from '../src/app';

const allowedOrigin = 'https://finteam-shell-dev.pages.dev';
const testEnv: ApiBindings = {
  APP_ENV: 'dev',
  APP_VERSION: '0.1.0',
  ALLOWED_ORIGINS: allowedOrigin,
};

async function readProblem(response: Response): Promise<ProblemDetails> {
  expect(response.headers.get('content-type')).toContain('application/problem+json');
  return ProblemDetailsSchema.parse(await response.json());
}

describe('GET /api/v1/health', () => {
  it('responde 200 con el contrato HealthResponse y requestId', async () => {
    const app = createApp();
    const response = await app.request('http://api.local/api/v1/health', {}, testEnv);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.get('x-request-id')).toBeTruthy();

    const body = HealthResponseSchema.parse(await response.json());
    expect(body.status).toBe('ok');
    expect(body.version).toBe('0.1.0');
    expect(body.env).toBe('dev');
    expect(Number.isNaN(Date.parse(body.time))).toBe(false);
  });

  it('genera un requestId distinto en cada petición', async () => {
    const app = createApp();
    const first = await app.request('http://api.local/api/v1/health', {}, testEnv);
    const second = await app.request('http://api.local/api/v1/health', {}, testEnv);

    expect(first.headers.get('x-request-id')).not.toBe(second.headers.get('x-request-id'));
  });

  it('no expone la configuración del entorno en la respuesta', async () => {
    const app = createApp();
    const secret = 'sb_publishable_no-debe-salir-en-la-respuesta';
    const response = await app.request(
      'http://api.local/api/v1/health',
      {},
      {
        ...testEnv,
        SUPABASE_URL: 'https://finteam-dev.supabase.co',
        SUPABASE_ANON_KEY: secret,
        SUPABASE_JWT_ISSUER: 'https://finteam-dev.supabase.co/auth/v1',
      },
    );

    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain(secret);
  });
});

describe('validación de entrada', () => {
  it('responde 400 problem+json con requestId y detalles de Zod', async () => {
    const app = createApp();
    const schema = z.object({ nombre: z.string().min(1) });

    app.post('/__test/validation', async (c) => {
      const body = schema.parse(await c.req.json());
      return c.json(body, 200);
    });

    const response = await app.request(
      'http://api.local/__test/validation',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: '' }),
      },
      testEnv,
    );

    expect(response.status).toBe(400);
    const body = await readProblem(response);
    expect(body.status).toBe(400);
    expect(body.title).toBe('Solicitud inválida');
    expect(body.requestId).toBe(response.headers.get('x-request-id'));
    expect(body.errors?.[0]?.path).toBe('nombre');
  });
});

describe('CORS', () => {
  it('acepta el origen del Shell del entorno y devuelve cabeceras CORS', async () => {
    const app = createApp();
    const response = await app.request(
      'http://api.local/api/v1/health',
      { headers: { Origin: allowedOrigin } },
      testEnv,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('access-control-allow-origin')).toBe(allowedOrigin);
    expect(response.headers.get('vary')).toContain('Origin');
  });

  it('responde al preflight del origen permitido', async () => {
    const app = createApp();
    const response = await app.request(
      'http://api.local/api/v1/health',
      {
        method: 'OPTIONS',
        headers: {
          Origin: allowedOrigin,
          'Access-Control-Request-Method': 'GET',
        },
      },
      testEnv,
    );

    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(allowedOrigin);
    expect(response.headers.get('access-control-allow-methods')).toContain('GET');
  });

  it('rechaza con 403 un origen no permitido sin cabeceras CORS', async () => {
    const app = createApp();
    const response = await app.request(
      'http://api.local/api/v1/health',
      { headers: { Origin: 'https://origen-malicioso.example' } },
      testEnv,
    );

    expect(response.status).toBe(403);
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    const body = await readProblem(response);
    expect(body.title).toBe('Origen no permitido');
    expect(body.requestId).toBeTruthy();
  });
});

describe('errores', () => {
  it('responde 404 problem+json en rutas desconocidas', async () => {
    const app = createApp();
    const response = await app.request('http://api.local/no-existe', {}, testEnv);

    expect(response.status).toBe(404);
    const body = await readProblem(response);
    expect(body.title).toBe('No encontrado');
    expect(body.requestId).toBeTruthy();
  });

  it('oculta los detalles de un error interno con 500 problem+json', async () => {
    const app = createApp();
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    app.get('/__test/boom', () => {
      throw new Error('detalle interno secreto');
    });

    try {
      const response = await app.request('http://api.local/__test/boom', {}, testEnv);
      expect(response.status).toBe(500);
      const body = await readProblem(response);
      expect(body.title).toBe('Error interno');
      expect(body.detail).not.toContain('detalle interno secreto');
      expect(JSON.stringify(body)).not.toContain('detalle interno secreto');
      expect(body.requestId).toBeTruthy();
      expect(consoleSpy).toHaveBeenCalledOnce();
    } finally {
      consoleSpy.mockRestore();
    }
  });
});

describe('openapi.yaml', () => {
  it('coincide con el documento generado desde los esquemas', async () => {
    const yaml = await readFile(new URL('../../../openapi.yaml', import.meta.url), 'utf8');
    expect(parse(yaml)).toEqual(getOpenApiDocument(createApp()));
  });
});
