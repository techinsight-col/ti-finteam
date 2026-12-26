import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  type OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { HealthResponse } from '@finteam/contracts';
import { ApiClient, isApiError } from '@finteam/http-client';

type ApiStatusState = 'loading' | 'ok' | 'error';

@Component({
  selector: 'app-api-status',
  templateUrl: './api-status.html',
  styleUrl: './api-status.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ApiStatus implements OnInit {
  private readonly api = inject(ApiClient);
  private readonly destroyRef = inject(DestroyRef);
  private attempt = 0;

  protected readonly loading = signal(true);
  protected readonly health = signal<HealthResponse | null>(null);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly state = computed<ApiStatusState>(() => {
    if (this.loading()) {
      return 'loading';
    }
    return this.health() ? 'ok' : 'error';
  });

  ngOnInit(): void {
    this.check();
  }

  protected retry(): void {
    this.check();
  }

  private check(): void {
    const attempt = ++this.attempt;
    this.loading.set(true);
    this.health.set(null);
    this.errorMessage.set(null);

    this.api
      .health()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (health) => {
          if (attempt !== this.attempt) {
            return;
          }
          this.health.set(health);
          this.loading.set(false);
        },
        error: (error: unknown) => {
          if (attempt !== this.attempt) {
            return;
          }
          console.error('No se pudo consultar el estado de la API.', error);
          this.errorMessage.set(
            isApiError(error) ? error.detail : 'No se pudo consultar la API. Inténtalo de nuevo.',
          );
          this.loading.set(false);
        },
      });
  }
}
