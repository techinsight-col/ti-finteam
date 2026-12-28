import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { API_AUTH_HANDLER, type ApiAuthHandler } from './api-auth';
import { API_BASE_URL } from './api-client';
import { isApiError } from './api-error';

function isApiRequest(url: string, baseUrl: string): boolean {
  return url === baseUrl || url.startsWith(`${baseUrl}/`);
}

function hasAuthorization(header: string | null): boolean {
  return header !== null && header.trim().length > 0;
}

function getHttpStatus(error: unknown): number | null {
  if (error instanceof HttpErrorResponse) {
    return error.status;
  }
  if (isApiError(error)) {
    return error.status;
  }
  return null;
}

async function resolveRetryToken(
  auth: ApiAuthHandler,
  failedToken: string,
): Promise<string | null> {
  const currentToken = auth.getAccessToken();
  if (currentToken && currentToken !== failedToken) {
    return currentToken;
  }

  try {
    return await auth.refreshAccessToken();
  } catch {
    return null;
  }
}

async function notifyUnauthorized(auth: ApiAuthHandler): Promise<void> {
  try {
    await auth.handleUnauthorized();
  } catch {
    // El cierre de sesión local ya se intentó; se propaga el error original.
  }
}

/**
 * Añade el `Authorization: Bearer` de la sesión actual a las peticiones a la API.
 * Ante un 401 renueva el token una sola vez y reintenta la petición; si el 401
 * persiste (o la renovación falla), cierra la sesión del Shell.
 */
export const apiAuthInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(API_AUTH_HANDLER);
  const baseUrl = inject(API_BASE_URL).trim().replace(/\/+$/, '');

  if (
    !isApiRequest(request.url, baseUrl) ||
    hasAuthorization(request.headers.get('Authorization'))
  ) {
    return next(request);
  }

  const accessToken = auth.getAccessToken();
  if (!accessToken) {
    return next(request);
  }

  const authorizedRequest = request.clone({
    setHeaders: { Authorization: `Bearer ${accessToken}` },
  });

  return next(authorizedRequest).pipe(
    catchError((error: unknown) => {
      if (getHttpStatus(error) !== 401) {
        return throwError(() => error);
      }

      return from(resolveRetryToken(auth, accessToken)).pipe(
        switchMap((retryToken) => {
          if (!retryToken) {
            return from(notifyUnauthorized(auth)).pipe(switchMap(() => throwError(() => error)));
          }

          const retryRequest = request.clone({
            setHeaders: { Authorization: `Bearer ${retryToken}` },
          });
          return next(retryRequest).pipe(
            catchError((retryError: unknown) => {
              if (getHttpStatus(retryError) !== 401) {
                return throwError(() => retryError);
              }
              return from(notifyUnauthorized(auth)).pipe(
                switchMap(() => throwError(() => retryError)),
              );
            }),
          );
        }),
      );
    }),
  );
};
