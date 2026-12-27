import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { DEFAULT_AUTHENTICATED_ROUTE, LOGIN_PATH } from './auth-session';

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  if (auth.isAuthenticated()) {
    return true;
  }

  auth.rememberReturnUrl(state.url);
  return inject(Router).parseUrl(LOGIN_PATH);
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  if (!auth.isAuthenticated()) {
    return true;
  }

  return inject(Router).parseUrl(DEFAULT_AUTHENTICATED_ROUTE);
};
