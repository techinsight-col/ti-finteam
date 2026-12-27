import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { PwaService } from './pwa.service';

@Component({
  selector: 'app-update-notice',
  template: `
    @if (updateAvailable()) {
      <div class="update-notice" role="status" data-testid="update-notice">
        <span>Nueva versión disponible</span>
        <button
          type="button"
          class="update-notice__action"
          data-testid="update-accept"
          (click)="acceptUpdate()"
        >
          Actualizar
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      display: contents;
    }

    .update-notice {
      position: fixed;
      bottom: calc(4.5rem + env(safe-area-inset-bottom, 0px));
      left: 50%;
      z-index: 40;
      display: flex;
      align-items: center;
      gap: 0.75rem;
      max-width: calc(100vw - 2rem);
      padding: 0.625rem 0.75rem 0.625rem 1rem;
      border-radius: 999px;
      background: #0f172a;
      color: #ffffff;
      font-size: 0.875rem;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.24);
      transform: translateX(-50%);
    }

    .update-notice__action {
      flex-shrink: 0;
      padding: 0.375rem 0.75rem;
      border: 0;
      border-radius: 999px;
      background: #14b8a6;
      color: #042f2e;
      font-weight: 700;
      cursor: pointer;
    }

    .update-notice__action:hover {
      filter: brightness(1.05);
    }

    @media (min-width: 1024px) {
      .update-notice {
        right: 1.5rem;
        bottom: 1.5rem;
        left: auto;
        transform: none;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UpdateNotice {
  private readonly pwa = inject(PwaService);

  protected readonly updateAvailable = this.pwa.updateAvailable;

  protected acceptUpdate(): void {
    this.pwa.acceptUpdate();
  }
}
