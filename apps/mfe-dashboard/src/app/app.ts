import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { HealthResponse } from '@finteam/contracts';
import { ActiveTeamService, ApiClient } from '@finteam/http-client';

@Component({
  selector: 'app-dashboard-remote',
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  private readonly api = inject(ApiClient);
  private readonly activeTeamService = inject(ActiveTeamService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly activeTeam = this.activeTeamService.activeTeam;

  protected readonly summary = [
    { label: 'Ingresos', value: '$ 0,00' },
    { label: 'Gastos', value: '$ 0,00' },
    { label: 'Saldo', value: '$ 0,00' },
  ] as const;

  protected readonly apiState = signal<'loading' | 'ok' | 'error'>('loading');
  protected readonly apiHealth = signal<HealthResponse | null>(null);

  constructor() {
    this.api
      .health()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (health) => {
          this.apiHealth.set(health);
          this.apiState.set('ok');
        },
        error: () => {
          this.apiState.set('error');
        },
      });
  }
}
