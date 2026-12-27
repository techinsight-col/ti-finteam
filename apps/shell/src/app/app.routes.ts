import { Routes } from '@angular/router';
import { authGuard, guestGuard } from './auth/auth.guard';
import { sections } from './sections';

export const routes: Routes = [
  {
    path: 'login',
    title: 'Iniciar sesión · FinTeam',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/login-page/login-page').then((m) => m.LoginPage),
  },
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  ...sections.map((section) => ({
    path: section.path,
    title: `${section.label} · FinTeam`,
    canActivate: [authGuard],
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
    canActivate: [authGuard],
    loadComponent: () =>
      import('./pages/not-found-page/not-found-page').then((m) => m.NotFoundPage),
  },
];
