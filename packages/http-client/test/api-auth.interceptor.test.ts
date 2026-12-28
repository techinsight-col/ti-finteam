import '@angular/compiler';
import {
  HttpErrorResponse,
  HttpHeaders,
  HttpRequest,
  HttpResponse,
  type HttpEvent,
  type HttpHandlerFn,
} from '@angular/common/http';
import { Injector, runInInjectionContext } from '@angular/core';
import { firstValueFrom, of, throwError, type Observable } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  API_AUTH_HANDLER,
  API_BASE_URL,
  apiAuthInterceptor,
  apiErrorInterceptor,
  isApiError,
  type ApiAuthHandler,
} from '../src/index';

const baseUrl = 'https://api.example.test/api/v1';
const mePayload = {
  id: 'user-1',
  name: 'Ana Prueba',
  email: 'ana@example.com',
  avatar: 'https://example.com/ana.png',
};

const unauthorizedProblem = {
  type: 'about:blank',
  title: 'Token expirado',
  status: 401,
  detail: 'El token de acceso ha expirado.',
  requestId: 'req-401',
  code: 'token_expirado',
};

interface FakeAuth {
  token: string | null;
  nextToken: string | null;
  shouldThrow: boolean;
  getAccessToken: ReturnType<typeof vi.fn<ApiAuthHandler['getAccessToken']>>;
  refreshAccessToken: ReturnType<typeof vi.fn<ApiAuthHandler['refreshAccessToken']>>;
  handleUnauthorized: ReturnType<typeof vi.fn<ApiAuthHandler['handleUnauthorized']>>;
}

function createFakeAuth(): FakeAuth {
  const auth: FakeAuth = {
    token: 'old-token',
    nextToken: 'new-token',
    shouldThrow: false,
    getAccessToken: vi.fn<ApiAuthHandler['getAccessToken']>(() => auth.token),
    refreshAccessToken: vi.fn<ApiAuthHandler['refreshAccessToken']>(() => {
      if (auth.shouldThrow) {
        return Promise.reject(new Error('refresh falló'));
      }
      if (!auth.nextToken) {
        return Promise.resolve(null);
      }
      auth.token = auth.nextToken;
      return Promise.resolve(auth.nextToken);
    }),
    handleUnauthorized: vi.fn<ApiAuthHandler['handleUnauthorized']>(() => undefined),
  };
  return auth;
}

type FakeResponse = HttpResponse<unknown> | HttpErrorResponse;

interface Harness {
  readonly auth: FakeAuth;
  readonly calls: HttpRequest<unknown>[];
  run(request?: HttpRequest<unknown>): Observable<HttpEvent<unknown>>;
}

function createHarness(
  options: { token?: string | null; responses?: FakeResponse[] } = {},
): Harness {
  const auth = createFakeAuth();
  if (options.token !== undefined) {
    auth.token = options.token;
  }
  const responses = [...(options.responses ?? [])];
  const calls: HttpRequest<unknown>[] = [];

  const backend = vi.fn<HttpHandlerFn>((request) => {
    calls.push(request);
    const response = responses.shift();
    if (!response) {
      throw new Error('No hay más respuestas simuladas.');
    }
    return response instanceof HttpErrorResponse ? throwError(() => response) : of(response);
  });

  const injector = Injector.create({
    providers: [
      { provide: API_BASE_URL, useValue: `${baseUrl}/` },
      { provide: API_AUTH_HANDLER, useValue: auth },
    ],
  });

  const handler: HttpHandlerFn = (request) =>
    runInInjectionContext(injector, () => apiErrorInterceptor(request, backend));

  return {
    auth,
    calls,
    run: (request = new HttpRequest('GET', `${baseUrl}/me`)) =>
      runInInjectionContext(injector, () => apiAuthInterceptor(request, handler)),
  };
}

function okResponse(body: unknown): HttpResponse<unknown> {
  return new HttpResponse({ status: 200, body });
}

function unauthorizedResponse(): HttpErrorResponse {
  return new HttpErrorResponse({
    status: 401,
    statusText: 'Unauthorized',
    error: unauthorizedProblem,
    url: `${baseUrl}/me`,
  });
}

describe('apiAuthInterceptor', () => {
  it('añade el Bearer de la sesión a las peticiones a la API', async () => {
    const harness = createHarness({ responses: [okResponse(mePayload)] });

    const response = firstValueFrom(harness.run());

    await expect(response).resolves.toMatchObject({ body: mePayload });
    expect(harness.calls).toHaveLength(1);
    expect(harness.calls[0]?.headers.get('Authorization')).toBe('Bearer old-token');
    expect(harness.auth.refreshAccessToken).not.toHaveBeenCalled();
  });

  it('no añade Authorization si no hay sesión', async () => {
    const harness = createHarness({ token: null, responses: [okResponse({ ok: true })] });

    await firstValueFrom(harness.run());

    expect(harness.calls[0]?.headers.has('Authorization')).toBe(false);
  });

  it('no añade Authorization a URLs fuera de la API', async () => {
    const harness = createHarness({ responses: [okResponse({ ok: true })] });

    await firstValueFrom(harness.run(new HttpRequest('GET', 'https://otro.example.test/recurso')));

    expect(harness.calls[0]?.headers.has('Authorization')).toBe(false);
  });

  it('respeta un Authorization ya presente en la petición', async () => {
    const harness = createHarness({ responses: [okResponse({ ok: true })] });
    const request = new HttpRequest('GET', `${baseUrl}/me`, null, {
      headers: new HttpHeaders({ Authorization: 'Bearer explicit-token' }),
    });

    await firstValueFrom(harness.run(request));

    expect(harness.calls[0]?.headers.get('Authorization')).toBe('Bearer explicit-token');
  });

  it('ante un 401 renueva el token una vez, reintenta y devuelve la respuesta', async () => {
    const harness = createHarness({
      responses: [unauthorizedResponse(), okResponse(mePayload)],
    });

    const response = firstValueFrom(harness.run());

    await expect(response).resolves.toMatchObject({ body: mePayload });
    expect(harness.calls).toHaveLength(2);
    expect(harness.calls[0]?.headers.get('Authorization')).toBe('Bearer old-token');
    expect(harness.calls[1]?.headers.get('Authorization')).toBe('Bearer new-token');
    expect(harness.auth.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(harness.auth.handleUnauthorized).not.toHaveBeenCalled();
  });

  it('si el 401 persiste tras renovar, cierra sesión y propaga el error normalizado', async () => {
    const harness = createHarness({
      responses: [unauthorizedResponse(), unauthorizedResponse()],
    });

    const response = firstValueFrom(harness.run());

    await expect(response).rejects.toSatisfy(
      (error: unknown) =>
        isApiError(error) &&
        error.status === 401 &&
        error.code === 'token_expirado' &&
        error.requestId === 'req-401',
    );
    expect(harness.calls).toHaveLength(2);
    expect(harness.calls[1]?.headers.get('Authorization')).toBe('Bearer new-token');
    expect(harness.auth.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(harness.auth.handleUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('si la renovación devuelve null, cierra sesión sin reintentar', async () => {
    const harness = createHarness({ responses: [unauthorizedResponse()] });
    harness.auth.nextToken = null;

    const response = firstValueFrom(harness.run());

    await expect(response).rejects.toSatisfy(
      (error: unknown) => isApiError(error) && error.status === 401,
    );
    expect(harness.calls).toHaveLength(1);
    expect(harness.auth.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(harness.auth.handleUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('si la renovación lanza un error, cierra sesión sin reintentar', async () => {
    const harness = createHarness({ responses: [unauthorizedResponse()] });
    harness.auth.shouldThrow = true;

    const response = firstValueFrom(harness.run());

    await expect(response).rejects.toSatisfy(
      (error: unknown) => isApiError(error) && error.status === 401,
    );
    expect(harness.calls).toHaveLength(1);
    expect(harness.auth.handleUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('si el token ya cambió en vuelo, reintenta sin renovar otra vez', async () => {
    const harness = createHarness({
      responses: [unauthorizedResponse(), okResponse(mePayload)],
    });
    harness.auth.getAccessToken
      .mockReturnValueOnce('old-token')
      .mockReturnValue('already-refreshed-token');

    const response = firstValueFrom(harness.run());

    await expect(response).resolves.toMatchObject({ body: mePayload });
    expect(harness.calls[0]?.headers.get('Authorization')).toBe('Bearer old-token');
    expect(harness.calls[1]?.headers.get('Authorization')).toBe('Bearer already-refreshed-token');
    expect(harness.auth.refreshAccessToken).not.toHaveBeenCalled();
    expect(harness.auth.handleUnauthorized).not.toHaveBeenCalled();
  });

  it('no renueva ante errores distintos de 401', async () => {
    const harness = createHarness({
      responses: [
        new HttpErrorResponse({
          status: 400,
          error: {
            type: 'about:blank',
            title: 'Solicitud inválida',
            status: 400,
            detail: 'Datos inválidos.',
            requestId: 'req-400',
          },
        }),
      ],
    });

    const response = firstValueFrom(harness.run());

    await expect(response).rejects.toSatisfy(
      (error: unknown) => isApiError(error) && error.status === 400,
    );
    expect(harness.calls).toHaveLength(1);
    expect(harness.auth.refreshAccessToken).not.toHaveBeenCalled();
    expect(harness.auth.handleUnauthorized).not.toHaveBeenCalled();
  });
});
