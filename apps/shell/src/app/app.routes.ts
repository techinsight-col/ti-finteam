import { Routes } from '@angular/router';
import { authGuard, guestGuard, teamsGuard } from './auth/auth.guard';
import { sections } from './sections';

export const routes: Routes = [
  {
    path: 'login',
    title: 'Iniciar sesión · FinTeam',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/login-page/login-page').then((m) => m.LoginPage),
  },
  {
    path: 'onboarding',
    title: 'Crea tu equipo · FinTeam',
    canActivate: [authGuard, teamsGuard],
    loadComponent: () =>
      import('./pages/onboarding-page/onboarding-page').then((m) => m.OnboardingPage),
  },
  {
    path: 'invitar/:token',
    title: 'Invitación · FinTeam',
    canActivate: [authGuard],
    data: {
      heading: 'Invitación',
      description: 'Aquí verás el resumen de la invitación para unirte a un equipo.',
    },
    loadComponent: () =>
      import('./pages/placeholder-page/placeholder-page').then((m) => m.PlaceholderPage),
  },
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  ...sections.map((section) => ({
    path: section.path,
    title: `${section.label} · FinTeam`,
    canActivate: [authGuard, teamsGuard],
    data: {
      heading: section.label,
      description: section.description,
      ...(section.remote ? { remote: section.remote } : {}),
    },
    loadComponent: section.remote
      ? () => import('./pages/remote-page/remote-page').then((m) => m.RemotePage)
      : section.path === 'configuracion'
        ? () =>
            import('./pages/environment-config-page/environment-config-page').then(
              (m) => m.EnvironmentConfigPage,
            )
        : () => import('./pages/placeholder-page/placeholder-page').then((m) => m.PlaceholderPage),
  })),
  {
    path: '**',
    title: 'Página no encontrada · FinTeam',
    canActivate: [authGuard, teamsGuard],
    loadComponent: () =>
      import('./pages/not-found-page/not-found-page').then((m) => m.NotFoundPage),
  },
];
