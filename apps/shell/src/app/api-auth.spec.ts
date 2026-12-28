import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  API_AUTH_HANDLER,
  API_BASE_URL,
  ApiClient,
  apiAuthInterceptor,
  apiErrorInterceptor,
  isApiError,
  type ApiAuthHandler,
} from '@finteam/http-client';
import { firstValueFrom } from 'rxjs';

const baseUrl = 'https://api.example.test/api/v1';
const mePayload = {
  id: 'user-1',
  name: 'Ana Prueba',
  email: 'ana@example.com',
  avatar: null,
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
  getAccessToken: ReturnType<typeof vi.fn<ApiAuthHandler['getAccessToken']>>;
  refreshAccessToken: ReturnType<typeof vi.fn<ApiAuthHandler['refreshAccessToken']>>;
  handleUnauthorized: ReturnType<typeof vi.fn<ApiAuthHandler['handleUnauthorized']>>;
}

async function flushAsync(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('AuthService + apiAuthInterceptor en el Shell', () => {
  let client: ApiClient;
  let http: HttpTestingController;
  let auth: FakeAuth;

  beforeEach(() => {
    auth = {
      token: 'old-token',
      nextToken: 'new-token',
      getAccessToken: vi.fn<ApiAuthHandler['getAccessToken']>(() => auth.token),
      refreshAccessToken: vi.fn<ApiAuthHandler['refreshAccessToken']>(async () => {
        auth.token = auth.nextToken;
        return auth.nextToken;
      }),
      handleUnauthorized: vi.fn<ApiAuthHandler['handleUnauthorized']>(() => undefined),
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiAuthInterceptor, apiErrorInterceptor])),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: `${baseUrl}/` },
        { provide: API_AUTH_HANDLER, useValue: auth },
      ],
    });

    client = TestBed.inject(ApiClient);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  it('llama a GET /me con el Bearer de la sesión y valida MeResponse', async () => {
    const response = firstValueFrom(client.me());

    const request = http.expectOne(`${baseUrl}/me`);
    expect(request.request.method).toBe('GET');
    expect(request.request.headers.get('Authorization')).toBe('Bearer old-token');
    request.flush(mePayload);

    await expect(response).resolves.toEqual(mePayload);
    expect(auth.refreshAccessToken).not.toHaveBeenCalled();
  });

  it('ante un 401 renueva una vez, reintenta con el token nuevo y devuelve el perfil', async () => {
    const response = firstValueFrom(client.me());

    http.expectOne(`${baseUrl}/me`).flush(unauthorizedProblem, {
      status: 401,
      statusText: 'Unauthorized',
      headers: { 'content-type': 'application/problem+json' },
    });
    await flushAsync();

    const retry = http.expectOne(`${baseUrl}/me`);
    expect(retry.request.headers.get('Authorization')).toBe('Bearer new-token');
    retry.flush(mePayload);

    await expect(response).resolves.toEqual(mePayload);
    expect(auth.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(auth.handleUnauthorized).not.toHaveBeenCalled();
  });

  it('si el 401 persiste cierra la sesión y conserva el código de dominio', async () => {
    const response = firstValueFrom(client.me());

    http.expectOne(`${baseUrl}/me`).flush(unauthorizedProblem, {
      status: 401,
      statusText: 'Unauthorized',
      headers: { 'content-type': 'application/problem+json' },
    });
    await flushAsync();
    http.expectOne(`${baseUrl}/me`).flush(unauthorizedProblem, {
      status: 401,
      statusText: 'Unauthorized',
      headers: { 'content-type': 'application/problem+json' },
    });

    await expect(response).rejects.toSatisfy(
      (error: unknown) =>
        isApiError(error) &&
        error.status === 401 &&
        error.code === 'token_expirado' &&
        error.requestId === 'req-401',
    );
    expect(auth.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(auth.handleUnauthorized).toHaveBeenCalledTimes(1);
  });
});
