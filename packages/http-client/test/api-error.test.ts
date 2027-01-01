import '@angular/compiler';
import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { TimeoutError } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { ApiError, isApiError, normalizeApiError } from '../src/index';

describe('normalizeApiError', () => {
  it('normaliza un error de red como ApiError sin conexión', () => {
    const normalized = normalizeApiError(new HttpErrorResponse({ status: 0 }));

    expect(isApiError(normalized)).toBe(true);
    expect(normalized.kind).toBe('network');
    expect(normalized.status).toBe(0);
    expect(normalized.detail).toContain('No se pudo conectar con la API');
  });

  it('extrae el ProblemDetails de una respuesta HTTP de error', () => {
    const response = new HttpErrorResponse({
      status: 400,
      headers: new HttpHeaders({ 'x-request-id': 'req-header' }),
      error: {
        type: 'about:blank',
        title: 'Solicitud inválida',
        status: 400,
        detail: 'La solicitud contiene datos inválidos.',
        requestId: 'req-body',
        code: 'solicitud_invalida',
        errors: [{ path: 'nombre', message: 'Expected string' }],
      },
    });

    const normalized = normalizeApiError(response);

    expect(normalized.kind).toBe('http');
    expect(normalized.status).toBe(400);
    expect(normalized.title).toBe('Solicitud inválida');
    expect(normalized.detail).toBe('La solicitud contiene datos inválidos.');
    expect(normalized.requestId).toBe('req-body');
    expect(normalized.code).toBe('solicitud_invalida');
    expect(normalized.errors).toEqual([{ path: 'nombre', message: 'Expected string' }]);
  });

  it('conserva el correo enmascarado de un 403 correo_no_coincide', () => {
    const response = new HttpErrorResponse({
      status: 403,
      error: {
        type: 'about:blank',
        title: 'Correo no coincide',
        status: 403,
        detail: 'La invitación fue enviada a otro correo electrónico.',
        requestId: 'req-masked',
        code: 'correo_no_coincide',
        maskedEmail: 'i***@example.com',
      },
    });

    const normalized = normalizeApiError(response);

    expect(normalized.status).toBe(403);
    expect(normalized.code).toBe('correo_no_coincide');
    expect(normalized.maskedEmail).toBe('i***@example.com');
  });

  it('usa un mensaje genérico si el cuerpo de error no cumple ProblemDetails', () => {
    const response = new HttpErrorResponse({
      status: 502,
      headers: new HttpHeaders({ 'x-request-id': 'req-header' }),
      error: { mensaje: 'fallo interno' },
    });

    const normalized = normalizeApiError(response);

    expect(normalized.kind).toBe('http');
    expect(normalized.status).toBe(502);
    expect(normalized.detail).toContain('502');
    expect(normalized.requestId).toBe('req-header');
  });

  it('normaliza el timeout', () => {
    const normalized = normalizeApiError(new TimeoutError());

    expect(normalized.kind).toBe('timeout');
    expect(normalized.title).toBe('Tiempo de espera agotado');
  });

  it('conserva un ApiError existente y normaliza errores desconocidos', () => {
    const existing = new ApiError({
      kind: 'http',
      status: 500,
      title: 'Error interno',
      detail: 'Se produjo un error interno. Inténtalo más tarde.',
    });

    expect(normalizeApiError(existing)).toBe(existing);

    const unknown = normalizeApiError(new Error('detalle interno'));
    expect(unknown.kind).toBe('unknown');
    expect(unknown.detail).not.toContain('detalle interno');
  });
});
