import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { ONBOARDING_PATH, TeamsService } from '../teams/teams.service';
import { AuthService } from './auth.service';
import { DEFAULT_AUTHENTICATED_ROUTE, LOGIN_PATH } from './auth-session';

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  if (auth.isAuthenticated()) {
    return true;
  }

  inject(TeamsService).reset();
  auth.rememberReturnUrl(state.url);
  return inject(Router).parseUrl(LOGIN_PATH);
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  if (!auth.isAuthenticated()) {
    inject(TeamsService).reset();
    return true;
  }

  return inject(Router).parseUrl(DEFAULT_AUTHENTICATED_ROUTE);
};

export const teamsGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  if (!auth.isAuthenticated()) {
    return true;
  }

  const teams = inject(TeamsService);
  const router = inject(Router);
  await teams.ensureLoaded();
  if (teams.status() !== 'ready') {
    return true;
  }

  const path = state.url.split(/[?#]/, 1)[0] ?? state.url;
  const isOnboarding = path === ONBOARDING_PATH || path.startsWith(`${ONBOARDING_PATH}/`);

  if (teams.hasTeams()) {
    return isOnboarding ? router.parseUrl(DEFAULT_AUTHENTICATED_ROUTE) : true;
  }

  return isOnboarding ? true : router.parseUrl(ONBOARDING_PATH);
};
