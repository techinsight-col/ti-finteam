import {
  DestroyRef,
  Injectable,
  InjectionToken,
  type Signal,
  inject,
  isDevMode,
  signal,
} from '@angular/core';

export const PWA_ENABLED = new InjectionToken<boolean>('PWA_ENABLED', {
  providedIn: 'root',
  factory: () => !isDevMode(),
});

export const PWA_RELOAD = new InjectionToken<() => void>('PWA_RELOAD', {
  providedIn: 'root',
  factory: () => () => window.location.reload(),
});

const SERVICE_WORKER_URL = 'sw.js';
const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000;

@Injectable({ providedIn: 'root' })
export class PwaService {
  private readonly enabled = inject(PWA_ENABLED);
  private readonly reload = inject(PWA_RELOAD);
  private readonly destroyRef = inject(DestroyRef);
  private readonly updateAvailableState = signal(false);

  private registration: ServiceWorkerRegistration | null = null;
  private initialized = false;
  private acceptingUpdate = false;
  private destroyed = false;
  private updateTimer: ReturnType<typeof setInterval> | null = null;

  readonly updateAvailable: Signal<boolean> = this.updateAvailableState.asReadonly();

  async initialize(): Promise<void> {
    if (
      this.initialized ||
      !this.enabled ||
      typeof navigator === 'undefined' ||
      !('serviceWorker' in navigator)
    ) {
      return;
    }

    this.initialized = true;
    const container = navigator.serviceWorker;

    container.addEventListener('controllerchange', this.onControllerChange);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }

    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      container.removeEventListener('controllerchange', this.onControllerChange);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.onVisibilityChange);
      }
      if (this.updateTimer !== null) {
        clearInterval(this.updateTimer);
        this.updateTimer = null;
      }
    });

    try {
      const registration = await container.register(SERVICE_WORKER_URL, {
        updateViaCache: 'none',
      });
      if (this.destroyed) {
        return;
      }

      this.registration = registration;
      this.trackRegistration(registration);
      this.updateTimer = setInterval(() => this.checkForUpdate(), UPDATE_CHECK_INTERVAL_MS);
    } catch (error: unknown) {
      console.warn('No se pudo registrar el service worker.', error);
    }
  }

  acceptUpdate(): void {
    const waiting = this.registration?.waiting;
    if (!waiting) {
      return;
    }

    this.acceptingUpdate = true;
    waiting.postMessage({ type: 'SKIP_WAITING' });
  }

  private trackRegistration(registration: ServiceWorkerRegistration): void {
    if (registration.waiting && navigator.serviceWorker.controller) {
      this.updateAvailableState.set(true);
    }

    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) {
        return;
      }

      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          this.updateAvailableState.set(true);
        }
      });
    });
  }

  private checkForUpdate(): void {
    if (!this.registration) {
      return;
    }

    void this.registration.update().catch((error: unknown) => {
      console.warn('No se pudo comprobar si hay una nueva versión.', error);
    });
  }

  private readonly onVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') {
      this.checkForUpdate();
    }
  };

  private readonly onControllerChange = (): void => {
    if (!this.acceptingUpdate) {
      return;
    }

    this.acceptingUpdate = false;
    this.updateAvailableState.set(false);
    this.reload();
  };
}
