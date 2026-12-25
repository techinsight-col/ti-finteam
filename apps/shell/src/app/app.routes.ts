import { Routes } from '@angular/router';
import { sections } from './sections';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  ...sections.map((section) => ({
    path: section.path,
    title: `${section.label} · FinTeam`,
    data: { heading: section.label, description: section.description },
    loadComponent: () =>
      import('./pages/placeholder-page/placeholder-page').then((m) => m.PlaceholderPage),
  })),
  {
    path: '**',
    title: 'Página no encontrada · FinTeam',
    loadComponent: () =>
      import('./pages/not-found-page/not-found-page').then((m) => m.NotFoundPage),
  },
];
