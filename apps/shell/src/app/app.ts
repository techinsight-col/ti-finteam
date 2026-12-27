import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ApiStatus } from './api-status/api-status';
import { UpdateNotice } from './pwa/update-notice';
import { sections } from './sections';

@Component({
  selector: 'app-root',
  imports: [ApiStatus, RouterLink, RouterLinkActive, RouterOutlet, UpdateNotice],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly navItems = sections;
  protected readonly addMovementNotice = signal(false);

  protected onAddMovement(): void {
    this.addMovementNotice.set(true);
  }

  protected dismissNotice(): void {
    this.addMovementNotice.set(false);
  }
}
