import { describe, expect, it } from 'vitest';
import { HealthResponseSchema, ProblemDetailsSchema } from '../src/index';

describe('HealthResponseSchema', () => {
  it('acepta una respuesta de salud válida', () => {
    const parsed = HealthResponseSchema.parse({
      status: 'ok',
      version: '0.1.0',
      env: 'dev',
      time: '2026-12-25T12:00:00.000Z',
    });

    expect(parsed.env).toBe('dev');
  });

  it('rechaza un entorno desconocido', () => {
    const result = HealthResponseSchema.safeParse({
      status: 'ok',
      version: '0.1.0',
      env: 'staging',
      time: '2026-12-25T12:00:00.000Z',
    });

    expect(result.success).toBe(false);
  });

  it('rechaza un estado distinto de ok', () => {
    const result = HealthResponseSchema.safeParse({
      status: 'error',
      version: '0.1.0',
      env: 'dev',
      time: '2026-12-25T12:00:00.000Z',
    });

    expect(result.success).toBe(false);
  });

  it('rechaza campos extra', () => {
    const result = HealthResponseSchema.safeParse({
      status: 'ok',
      version: '0.1.0',
      env: 'dev',
      time: '2026-12-25T12:00:00.000Z',
      extra: true,
    });

    expect(result.success).toBe(false);
  });
});

describe('ProblemDetailsSchema', () => {
  it('acepta un problema con requestId', () => {
    const parsed = ProblemDetailsSchema.parse({
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail: 'La solicitud contiene datos inválidos.',
      requestId: 'req-1',
      errors: [{ path: 'nombre', message: 'Expected string' }],
    });

    expect(parsed.status).toBe(400);
    expect(parsed.errors).toHaveLength(1);
  });

  it('exige requestId y un status válido', () => {
    expect(
      ProblemDetailsSchema.safeParse({
        type: 'about:blank',
        title: 'Bad Request',
        status: 400,
        detail: 'x',
      }).success,
    ).toBe(false);

    expect(
      ProblemDetailsSchema.safeParse({
        type: 'about:blank',
        title: 'Bad Request',
        status: 99,
        detail: 'x',
        requestId: 'req-1',
      }).success,
    ).toBe(false);
  });
});
