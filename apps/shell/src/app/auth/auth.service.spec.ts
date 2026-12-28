import { TestBed } from '@angular/core/testing';
import {
  type AuthBrowser,
  AUTH_BROWSER,
  AUTH_CONFIG,
  AUTH_FETCH,
  AUTH_STORAGE,
  type KeyValueStorage,
} from './auth.tokens';
import { AuthService } from './auth.service';
import {
  AUTH_ERROR_MESSAGES,
  AUTH_STORAGE_KEYS,
  createCodeChallenge,
  type AuthSession,
} from './auth-session';
import { Router } from '@angular/router';

class MemoryStorage implements KeyValueStorage {
  readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }
}

class FakeBrowser implements AuthBrowser {
  readonly origin = 'http://localhost:4200';
  href = `${this.origin}/dashboard`;
  readonly replaceUrl = vi.fn((url: string) => {
    this.href = new URL(url, this.origin).href;
  });
  readonly navigate = vi.fn();
}

const NOW = new Date('2026-12-27T12:00:00.000Z').getTime();

function storedSession(overrides: Partial<AuthSession> = {}): AuthSession {
  return {
    accessToken: 'stored-access-token',
    refreshToken: 'stored-refresh-token',
    expiresAt: NOW + 3_600_000,
    user: {
      id: 'user-1',
      email: 'ana@example.com',
      name: 'Ana Prueba',
      avatarUrl: null,
    },
    ...overrides,
  };
}

function tokenPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    access_token: 'new-access-token',
    refresh_token: 'new-refresh-token',
    expires_in: 3600,
    user: {
      id: 'user-1',
      email: 'ana@example.com',
      user_metadata: {
        full_name: 'Ana Prueba',
        avatar_url: 'https://example.com/ana.png',
      },
    },
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('AuthService', () => {
  let storage: MemoryStorage;
  let browser: FakeBrowser;
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
  let router: { navigateByUrl: ReturnType<typeof vi.fn> };

  function createService(anonKey = 'anon-test-key'): AuthService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AUTH_CONFIG,
          useValue: { supabaseUrl: 'http://127.0.0.1:54321/', supabaseAnonKey: anonKey },
        },
        { provide: AUTH_STORAGE, useValue: storage },
        { provide: AUTH_BROWSER, useValue: browser },
        { provide: AUTH_FETCH, useValue: fetchMock },
        { provide: Router, useValue: router },
      ],
    });
    return TestBed.inject(AuthService);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    storage = new MemoryStorage();
    browser = new FakeBrowser();
    fetchMock = vi.fn<typeof fetch>();
    router = { navigateByUrl: vi.fn(async () => true) };
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it('queda sin sesión cuando no hay nada guardado', async () => {
    const service = createService();

    await service.initialize();

    expect(service.status()).toBe('unauthenticated');
    expect(service.isAuthenticated()).toBe(false);
    expect(service.session()).toBeNull();
    expect(service.errorMessage()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('inicia el flujo OAuth con PKCE y redirige a Supabase', async () => {
    const service = createService();

    await expect(service.signInWithGoogle()).resolves.toBe(true);

    const verifier = storage.getItem(AUTH_STORAGE_KEYS.pkceVerifier);
    expect(verifier).not.toBeNull();
    expect(browser.navigate).toHaveBeenCalledTimes(1);
    const authorizeUrl = new URL(browser.navigate.mock.calls[0]?.[0] as string);
    expect(`${authorizeUrl.origin}${authorizeUrl.pathname}`).toBe(
      'http://127.0.0.1:54321/auth/v1/authorize',
    );
    expect(authorizeUrl.searchParams.get('provider')).toBe('google');
    expect(authorizeUrl.searchParams.get('redirect_to')).toBe(browser.origin);
    expect(authorizeUrl.searchParams.get('code_challenge_method')).toBe('s256');
    expect(authorizeUrl.searchParams.get('code_challenge')).toBe(
      await createCodeChallenge(verifier as string),
    );
  });

  it('avisa cuando falta la clave pública de Supabase', async () => {
    const service = createService('');

    await expect(service.signInWithGoogle()).resolves.toBe(false);

    expect(browser.navigate).not.toHaveBeenCalled();
    expect(service.errorMessage()).toBe(AUTH_ERROR_MESSAGES.notConfigured);
  });

  it('canjea el código del callback, guarda la sesión y limpia la URL de retorno', async () => {
    storage.setItem(AUTH_STORAGE_KEYS.pkceVerifier, 'verifier-123');
    storage.setItem(AUTH_STORAGE_KEYS.returnUrl, '/movimientos?filtro=1');
    browser.href = `${browser.origin}/?code=auth-code-123`;
    fetchMock.mockResolvedValueOnce(jsonResponse(tokenPayload()));
    const service = createService();

    await service.initialize();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:54321/auth/v1/token?grant_type=pkce');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ apikey: 'anon-test-key' });
    expect(JSON.parse(init.body as string)).toEqual({
      auth_code: 'auth-code-123',
      code_verifier: 'verifier-123',
    });

    expect(service.status()).toBe('authenticated');
    expect(service.session()).toMatchObject({
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
      expiresAt: NOW + 3_600_000,
    });
    expect(service.user()).toEqual({
      id: 'user-1',
      email: 'ana@example.com',
      name: 'Ana Prueba',
      avatarUrl: 'https://example.com/ana.png',
    });
    expect(storage.getItem(AUTH_STORAGE_KEYS.pkceVerifier)).toBeNull();
    expect(storage.getItem(AUTH_STORAGE_KEYS.returnUrl)).toBeNull();
    expect(JSON.parse(storage.getItem(AUTH_STORAGE_KEYS.session) as string)).toMatchObject({
      accessToken: 'new-access-token',
    });
    expect(browser.replaceUrl).toHaveBeenCalledWith('/movimientos?filtro=1');
    expect(browser.href).toBe('http://localhost:4200/movimientos?filtro=1');
    expect(browser.href).not.toContain('code=');
  });

  it('muestra un mensaje claro si se cancela en Google y limpia el error de la URL', async () => {
    browser.href = `${browser.origin}/?error=access_denied&error_code=oauth_cancelled&error_description=User+denied`;
    const service = createService();

    await service.initialize();

    expect(service.status()).toBe('unauthenticated');
    expect(service.errorMessage()).toBe(AUTH_ERROR_MESSAGES.cancelled);
    expect(browser.replaceUrl).toHaveBeenCalledWith('/login');
    expect(browser.href).toBe('http://localhost:4200/login');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('muestra un mensaje genérico si falla el canje del código', async () => {
    storage.setItem(AUTH_STORAGE_KEYS.pkceVerifier, 'verifier-123');
    browser.href = `${browser.origin}/?code=auth-code-123`;
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'invalid_grant' }, 400));
    const service = createService();

    await service.initialize();

    expect(service.status()).toBe('unauthenticated');
    expect(service.errorMessage()).toBe(AUTH_ERROR_MESSAGES.failed);
    expect(storage.getItem(AUTH_STORAGE_KEYS.session)).toBeNull();
    expect(browser.replaceUrl).toHaveBeenCalledWith('/login');
  });

  it('recupera una sesión vigente al recargar sin pedir login', async () => {
    const session = storedSession();
    storage.setItem(AUTH_STORAGE_KEYS.session, JSON.stringify(session));
    const service = createService();

    await service.initialize();

    expect(service.status()).toBe('authenticated');
    expect(service.session()).toEqual(session);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(browser.replaceUrl).not.toHaveBeenCalled();
  });

  it('renueva al arrancar una sesión por vencer y persiste la nueva sesión', async () => {
    const session = storedSession({ expiresAt: NOW + 30_000 });
    storage.setItem(AUTH_STORAGE_KEYS.session, JSON.stringify(session));
    fetchMock.mockResolvedValueOnce(jsonResponse(tokenPayload()));
    const service = createService();

    await service.initialize();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:54321/auth/v1/token?grant_type=refresh_token');
    expect(JSON.parse(init.body as string)).toEqual({ refresh_token: 'stored-refresh-token' });
    expect(service.status()).toBe('authenticated');
    expect(service.session()?.accessToken).toBe('new-access-token');
    expect(JSON.parse(storage.getItem(AUTH_STORAGE_KEYS.session) as string)).toMatchObject({
      accessToken: 'new-access-token',
    });
  });

  it('vuelve a login si no puede renovar la sesión al arrancar', async () => {
    storage.setItem(
      AUTH_STORAGE_KEYS.session,
      JSON.stringify(storedSession({ expiresAt: NOW + 30_000 })),
    );
    storage.setItem(AUTH_STORAGE_KEYS.activeTeam, 'equipo-1');
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'invalid_grant' }, 400));
    const service = createService();

    await service.initialize();

    expect(service.status()).toBe('unauthenticated');
    expect(service.session()).toBeNull();
    expect(service.errorMessage()).toBe(AUTH_ERROR_MESSAGES.expired);
    expect(storage.getItem(AUTH_STORAGE_KEYS.session)).toBeNull();
    expect(storage.getItem(AUTH_STORAGE_KEYS.activeTeam)).toBeNull();
  });

  it('cierra sesión, borra el equipo activo y vuelve al login', async () => {
    storage.setItem(AUTH_STORAGE_KEYS.session, JSON.stringify(storedSession()));
    storage.setItem(AUTH_STORAGE_KEYS.pkceVerifier, 'verifier');
    storage.setItem(AUTH_STORAGE_KEYS.returnUrl, '/configuracion');
    storage.setItem(AUTH_STORAGE_KEYS.activeTeam, 'equipo-42');
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const service = createService();
    await service.initialize();

    await service.signOut();

    expect(service.status()).toBe('unauthenticated');
    expect(service.session()).toBeNull();
    expect(storage.values.size).toBe(0);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/login', { replaceUrl: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:54321/auth/v1/logout');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer stored-access-token' });
  });

  it('limpia la sesión local aunque falle la revocación en Supabase', async () => {
    storage.setItem(AUTH_STORAGE_KEYS.session, JSON.stringify(storedSession()));
    storage.setItem(AUTH_STORAGE_KEYS.activeTeam, 'equipo-42');
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const service = createService();
    await service.initialize();

    await service.signOut();

    expect(service.status()).toBe('unauthenticated');
    expect(storage.values.size).toBe(0);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/login', { replaceUrl: true });
  });

  it('renueva en segundo plano el token antes de que venza', async () => {
    storage.setItem(
      AUTH_STORAGE_KEYS.session,
      JSON.stringify(storedSession({ expiresAt: NOW + 61_000 })),
    );
    fetchMock.mockResolvedValueOnce(jsonResponse(tokenPayload()));
    const service = createService();
    await service.initialize();

    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toBe('http://127.0.0.1:54321/auth/v1/token?grant_type=refresh_token');
    expect(service.status()).toBe('authenticated');
    expect(service.session()?.accessToken).toBe('new-access-token');
    expect(JSON.parse(storage.getItem(AUTH_STORAGE_KEYS.session) as string)).toMatchObject({
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
    });
  });

  it('vuelve al login y conserva la ruta si falla la renovación en segundo plano', async () => {
    browser.href = `${browser.origin}/configuracion`;
    storage.setItem(
      AUTH_STORAGE_KEYS.session,
      JSON.stringify(storedSession({ expiresAt: NOW + 61_000 })),
    );
    storage.setItem(AUTH_STORAGE_KEYS.activeTeam, 'equipo-42');
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'invalid_grant' }, 400));
    const service = createService();
    await service.initialize();

    await vi.advanceTimersByTimeAsync(1_000);

    expect(service.status()).toBe('unauthenticated');
    expect(service.session()).toBeNull();
    expect(service.errorMessage()).toBe(AUTH_ERROR_MESSAGES.expired);
    expect(storage.getItem(AUTH_STORAGE_KEYS.session)).toBeNull();
    expect(storage.getItem(AUTH_STORAGE_KEYS.activeTeam)).toBeNull();
    expect(storage.getItem(AUTH_STORAGE_KEYS.returnUrl)).toBe('/configuracion');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/login', { replaceUrl: true });
  });

  it('expone el token al interceptor HTTP y renueva la sesión una sola vez ante peticiones concurrentes', async () => {
    storage.setItem(AUTH_STORAGE_KEYS.session, JSON.stringify(storedSession()));
    const service = createService();

    expect(service.getAccessToken()).toBeNull();
    await service.initialize();
    expect(service.getAccessToken()).toBe('stored-access-token');

    fetchMock.mockResolvedValueOnce(jsonResponse(tokenPayload()));
    const [first, second] = await Promise.all([
      service.refreshAccessToken(),
      service.refreshAccessToken(),
    ]);

    expect(first).toBe('new-access-token');
    expect(second).toBe('new-access-token');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(service.getAccessToken()).toBe('new-access-token');
    expect(service.session()).toMatchObject({
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
    });
    expect(JSON.parse(storage.getItem(AUTH_STORAGE_KEYS.session) as string)).toMatchObject({
      accessToken: 'new-access-token',
    });
  });

  it('devuelve null si falla la renovación desde el interceptor y handleUnauthorized cierra la sesión', async () => {
    browser.href = `${browser.origin}/configuracion`;
    storage.setItem(AUTH_STORAGE_KEYS.session, JSON.stringify(storedSession()));
    storage.setItem(AUTH_STORAGE_KEYS.activeTeam, 'equipo-9');
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'invalid_grant' }, 400));
    const service = createService();
    await service.initialize();

    await expect(service.refreshAccessToken()).resolves.toBeNull();
    expect(service.status()).toBe('authenticated');

    service.handleUnauthorized();

    expect(service.status()).toBe('unauthenticated');
    expect(service.session()).toBeNull();
    expect(service.errorMessage()).toBe(AUTH_ERROR_MESSAGES.expired);
    expect(storage.getItem(AUTH_STORAGE_KEYS.session)).toBeNull();
    expect(storage.getItem(AUTH_STORAGE_KEYS.activeTeam)).toBeNull();
    expect(storage.getItem(AUTH_STORAGE_KEYS.returnUrl)).toBe('/configuracion');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/login', { replaceUrl: true });
  });

  it('handleUnauthorized no hace nada si ya no hay sesión', async () => {
    const service = createService();
    await service.initialize();

    service.handleUnauthorized();

    expect(service.status()).toBe('unauthenticated');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });
});
