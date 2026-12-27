import { Routes } from '@angular/router';
import { sections } from './sections';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  ...sections.map((section) => ({
    path: section.path,
    title: `${section.label} · FinTeam`,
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
    loadComponent: () =>
      import('./pages/not-found-page/not-found-page').then((m) => m.NotFoundPage),
  },
];
