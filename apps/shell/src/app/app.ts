import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ApiStatus } from './api-status/api-status';
import type { AuthUser } from './auth/auth-session';
import { AuthService } from './auth/auth.service';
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
  private readonly auth = inject(AuthService);

  protected readonly navItems = sections;
  protected readonly isAuthenticated = this.auth.isAuthenticated;
  protected readonly currentUser = this.auth.user;
  protected readonly addMovementNotice = signal(false);

  protected onAddMovement(): void {
    this.addMovementNotice.set(true);
  }

  protected dismissNotice(): void {
    this.addMovementNotice.set(false);
  }

  protected userInitial(user: AuthUser): string {
    const source = user.name.trim() || user.email.trim();
    return source ? source.charAt(0).toUpperCase() : '?';
  }

  protected async logout(): Promise<void> {
    await this.auth.signOut();
  }
}
