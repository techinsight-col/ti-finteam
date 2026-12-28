import { InjectionToken } from '@angular/core';

/**
 * Puente entre `@finteam/http-client` y la sesión del Shell.
 * El cliente HTTP es compartido por Shell y remotos y no conoce a AuthService;
 * el Shell registra un handler que aporta el token, renueva la sesión y cierra
 * sesión cuando corresponde.
 */
export interface ApiAuthHandler {
  getAccessToken(): string | null;
  refreshAccessToken(): Promise<string | null>;
  handleUnauthorized(): void | Promise<void>;
}

const NOOP_AUTH_HANDLER: ApiAuthHandler = {
  getAccessToken: () => null,
  refreshAccessToken: () => Promise.resolve(null),
  handleUnauthorized: () => undefined,
};

export const API_AUTH_HANDLER = new InjectionToken<ApiAuthHandler>('API_AUTH_HANDLER', {
  providedIn: 'root',
  factory: () => NOOP_AUTH_HANDLER,
});
