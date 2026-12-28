import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { ApiAuthHandler } from '@finteam/http-client';
import {
  AUTH_ERROR_MESSAGES,
  AUTH_STORAGE_KEYS,
  DEFAULT_AUTHENTICATED_ROUTE,
  LOGIN_PATH,
  type AuthCallback,
  type AuthSession,
  type AuthStatus,
  createCodeChallenge,
  createCodeVerifier,
  isCancelledAuthError,
  isSessionExpiring,
  parseAuthCallback,
  parseStoredSession,
  parseTokenResponse,
  sanitizeReturnUrl,
} from './auth-session';
import { AUTH_BROWSER, AUTH_CONFIG, AUTH_FETCH, AUTH_STORAGE } from './auth.tokens';

export const REFRESH_MARGIN_MS = 60_000;

@Injectable({ providedIn: 'root' })
export class AuthService implements ApiAuthHandler {
  private readonly config = inject(AUTH_CONFIG);
  private readonly browser = inject(AUTH_BROWSER);
  private readonly storage = inject(AUTH_STORAGE);
  private readonly fetchFn = inject(AUTH_FETCH);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private readonly sessionState = signal<AuthSession | null>(null);
  private readonly statusState = signal<AuthStatus>('loading');
  private readonly errorState = signal<string | null>(null);

  readonly session = this.sessionState.asReadonly();
  readonly status = this.statusState.asReadonly();
  readonly errorMessage = this.errorState.asReadonly();
  readonly isAuthenticated = computed(() => this.sessionState() !== null);
  readonly user = computed(() => this.sessionState()?.user ?? null);

  private initialized = false;
  private destroyed = false;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private refreshPromise: Promise<AuthSession | null> | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.clearRefreshTimer();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.onVisibilityChange);
      }
    });
  }

  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    this.initialized = true;
    this.statusState.set('loading');
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }

    const callback = parseAuthCallback(this.browser.href);
    if (callback.kind === 'error') {
      this.handleCallbackError(callback);
      return;
    }
    if (callback.kind === 'code') {
      await this.handleCallbackCode(callback.code);
      return;
    }

    const stored = parseStoredSession(this.storage.getItem(AUTH_STORAGE_KEYS.session));
    if (!stored) {
      this.statusState.set('unauthenticated');
      return;
    }

    if (isSessionExpiring(stored, Date.now(), REFRESH_MARGIN_MS)) {
      const refreshed = await this.refreshSession(stored.refreshToken, stored);
      if (!refreshed) {
        this.removeSessionArtifacts(true);
        this.errorState.set(AUTH_ERROR_MESSAGES.expired);
        this.statusState.set('unauthenticated');
        return;
      }
      this.applySession(refreshed);
      return;
    }

    this.applySession(stored);
  }

  rememberReturnUrl(url: string): void {
    const safeUrl = sanitizeReturnUrl(url);
    if (safeUrl) {
      this.storage.setItem(AUTH_STORAGE_KEYS.returnUrl, safeUrl);
    }
  }

  async signInWithGoogle(): Promise<boolean> {
    if (!this.isSupabaseConfigured()) {
      this.errorState.set(AUTH_ERROR_MESSAGES.notConfigured);
      return false;
    }

    this.errorState.set(null);
    try {
      const verifier = createCodeVerifier();
      const challenge = await createCodeChallenge(verifier);
      this.storage.setItem(AUTH_STORAGE_KEYS.pkceVerifier, verifier);

      const authorizeUrl = new URL(`${this.supabaseBaseUrl}/auth/v1/authorize`);
      authorizeUrl.searchParams.set('provider', 'google');
      authorizeUrl.searchParams.set('redirect_to', this.browser.origin);
      authorizeUrl.searchParams.set('code_challenge', challenge);
      authorizeUrl.searchParams.set('code_challenge_method', 's256');
      this.browser.navigate(authorizeUrl.toString());
      return true;
    } catch {
      this.storage.removeItem(AUTH_STORAGE_KEYS.pkceVerifier);
      this.errorState.set(AUTH_ERROR_MESSAGES.failed);
      return false;
    }
  }

  async signOut(): Promise<void> {
    const accessToken = this.sessionState()?.accessToken;
    this.removeSessionArtifacts(true);
    this.errorState.set(null);
    this.statusState.set('unauthenticated');

    if (accessToken) {
      void this.revokeSession(accessToken);
    }

    await this.router.navigateByUrl(LOGIN_PATH, { replaceUrl: true });
  }

  /** Token actual para el interceptor HTTP compartido (US-1.4). */
  getAccessToken(): string | null {
    return this.sessionState()?.accessToken ?? null;
  }

  /**
   * Renueva el token ante un 401 y devuelve el nuevo access token.
   * Reutiliza la deduplicación de `refreshSession` para peticiones simultáneas.
   */
  async refreshAccessToken(): Promise<string | null> {
    const current = this.sessionState();
    if (!current) {
      return null;
    }

    const refreshed = await this.refreshSession(current.refreshToken, current);
    if (!refreshed) {
      return null;
    }

    const latest = this.sessionState();
    if (latest !== current) {
      return latest?.accessToken ?? null;
    }

    this.applySession(refreshed);
    return refreshed.accessToken;
  }

  /** Cierra la sesión local y vuelve al login cuando el 401 persiste. */
  handleUnauthorized(): void {
    if (this.statusState() !== 'authenticated') {
      return;
    }
    this.expireRuntimeSession();
  }

  private async handleCallbackCode(code: string): Promise<void> {
    const verifier = this.storage.getItem(AUTH_STORAGE_KEYS.pkceVerifier);
    this.storage.removeItem(AUTH_STORAGE_KEYS.pkceVerifier);
    const returnUrl = sanitizeReturnUrl(this.storage.getItem(AUTH_STORAGE_KEYS.returnUrl));

    if (!verifier || !this.isSupabaseConfigured()) {
      this.removeSessionArtifacts(false);
      this.errorState.set(
        verifier ? AUTH_ERROR_MESSAGES.notConfigured : AUTH_ERROR_MESSAGES.failed,
      );
      this.browser.replaceUrl(LOGIN_PATH);
      this.statusState.set('unauthenticated');
      return;
    }

    try {
      const session = await this.exchangeCode(code, verifier);
      this.storage.removeItem(AUTH_STORAGE_KEYS.returnUrl);
      this.applySession(session);
      this.browser.replaceUrl(returnUrl ?? DEFAULT_AUTHENTICATED_ROUTE);
    } catch {
      this.removeSessionArtifacts(false);
      this.errorState.set(AUTH_ERROR_MESSAGES.failed);
      this.browser.replaceUrl(LOGIN_PATH);
      this.statusState.set('unauthenticated');
    }
  }

  private handleCallbackError(callback: Extract<AuthCallback, { kind: 'error' }>): void {
    this.storage.removeItem(AUTH_STORAGE_KEYS.pkceVerifier);
    this.removeSessionArtifacts(false);
    this.errorState.set(
      isCancelledAuthError(callback.error, callback.errorCode)
        ? AUTH_ERROR_MESSAGES.cancelled
        : AUTH_ERROR_MESSAGES.failed,
    );
    this.browser.replaceUrl(LOGIN_PATH);
    this.statusState.set('unauthenticated');
  }

  private applySession(session: AuthSession): void {
    this.sessionState.set(session);
    this.statusState.set('authenticated');
    this.errorState.set(null);
    this.storage.setItem(AUTH_STORAGE_KEYS.session, JSON.stringify(session));
    this.scheduleRefresh(session);
  }

  private removeSessionArtifacts(clearReturnUrl: boolean): void {
    this.clearRefreshTimer();
    this.sessionState.set(null);
    this.storage.removeItem(AUTH_STORAGE_KEYS.session);
    this.storage.removeItem(AUTH_STORAGE_KEYS.pkceVerifier);
    this.storage.removeItem(AUTH_STORAGE_KEYS.activeTeam);
    if (clearReturnUrl) {
      this.storage.removeItem(AUTH_STORAGE_KEYS.returnUrl);
    }
  }

  private async exchangeCode(code: string, verifier: string): Promise<AuthSession> {
    const response = await this.fetchFn(`${this.supabaseBaseUrl}/auth/v1/token?grant_type=pkce`, {
      method: 'POST',
      headers: this.jsonHeaders(),
      body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
    });

    if (!response.ok) {
      throw new Error('No se pudo canjear el código de autorización.');
    }

    const payload: unknown = await response.json();
    const session = parseTokenResponse(payload);
    if (!session) {
      throw new Error('La respuesta de sesión de Supabase no es válida.');
    }
    return session;
  }

  private async refreshSession(
    refreshToken: string,
    fallback: AuthSession,
  ): Promise<AuthSession | null> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    const request = (async (): Promise<AuthSession | null> => {
      try {
        const response = await this.fetchFn(
          `${this.supabaseBaseUrl}/auth/v1/token?grant_type=refresh_token`,
          {
            method: 'POST',
            headers: this.jsonHeaders(),
            body: JSON.stringify({ refresh_token: refreshToken }),
          },
        );

        if (!response.ok) {
          return null;
        }

        const payload: unknown = await response.json();
        return parseTokenResponse(payload, {
          user: fallback.user,
          refreshToken: fallback.refreshToken,
        });
      } catch {
        return null;
      }
    })();

    this.refreshPromise = request;
    try {
      return await request;
    } finally {
      if (this.refreshPromise === request) {
        this.refreshPromise = null;
      }
    }
  }

  private scheduleRefresh(session: AuthSession): void {
    this.clearRefreshTimer();
    if (this.destroyed) {
      return;
    }

    const delay = Math.max(0, session.expiresAt - Date.now() - REFRESH_MARGIN_MS);
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      void this.refreshInBackground();
    }, delay);
  }

  private async refreshInBackground(): Promise<void> {
    if (this.destroyed || this.statusState() !== 'authenticated') {
      return;
    }

    const current = this.sessionState();
    if (!current) {
      return;
    }

    const refreshed = await this.refreshSession(current.refreshToken, current);
    if (this.sessionState() !== current) {
      return;
    }

    if (!refreshed) {
      this.expireRuntimeSession();
      return;
    }

    this.applySession(refreshed);
  }

  private expireRuntimeSession(): void {
    const currentUrl = this.currentUrl();
    this.removeSessionArtifacts(true);
    if (currentUrl) {
      this.rememberReturnUrl(currentUrl);
    }
    this.errorState.set(AUTH_ERROR_MESSAGES.expired);
    this.statusState.set('unauthenticated');
    void this.router.navigateByUrl(LOGIN_PATH, { replaceUrl: true });
  }

  private currentUrl(): string | null {
    try {
      const url = new URL(this.browser.href);
      return sanitizeReturnUrl(`${url.pathname}${url.search}`);
    } catch {
      return null;
    }
  }

  private async revokeSession(accessToken: string): Promise<void> {
    try {
      await this.fetchFn(`${this.supabaseBaseUrl}/auth/v1/logout`, {
        method: 'POST',
        headers: this.jsonHeaders(accessToken),
      });
    } catch {
      // El cierre de sesión local ya se completó; revocar en el servidor es best-effort.
    }
  }

  private jsonHeaders(accessToken?: string): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const anonKey = this.config.supabaseAnonKey.trim();
    if (anonKey) {
      headers['apikey'] = anonKey;
    }
    if (accessToken) {
      headers['Authorization'] = `Bearer ${accessToken}`;
    }
    return headers;
  }

  private isSupabaseConfigured(): boolean {
    return (
      this.config.supabaseUrl.trim().length > 0 && this.config.supabaseAnonKey.trim().length > 0
    );
  }

  private get supabaseBaseUrl(): string {
    return this.config.supabaseUrl.trim().replace(/\/+$/, '');
  }

  private clearRefreshTimer(): void {
    if (this.refreshTimer !== null) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  private readonly onVisibilityChange = (): void => {
    if (typeof document === 'undefined' || document.visibilityState !== 'visible') {
      return;
    }

    const current = this.sessionState();
    if (!current || this.statusState() !== 'authenticated') {
      return;
    }

    if (isSessionExpiring(current, Date.now(), REFRESH_MARGIN_MS)) {
      void this.refreshInBackground();
    } else {
      this.scheduleRefresh(current);
    }
  };
}
