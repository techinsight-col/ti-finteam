import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ApiStatus } from './api-status/api-status';
import type { AuthUser } from './auth/auth-session';
import { AuthService } from './auth/auth.service';
import { UpdateNotice } from './pwa/update-notice';
import { sections } from './sections';
import { ONBOARDING_PATH, TeamsService } from './teams/teams.service';

@Component({
  selector: 'app-root',
  imports: [ApiStatus, RouterLink, RouterLinkActive, RouterOutlet, UpdateNotice],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly teams = inject(TeamsService);

  protected readonly navItems = sections;
  protected readonly isAuthenticated = this.auth.isAuthenticated;
  protected readonly currentUser = this.auth.user;
  protected readonly addMovementNotice = signal(false);

  constructor() {
    // Si el usuario abandona su último equipo, el Shell lleva al onboarding.
    effect(() => {
      if (
        this.isAuthenticated() &&
        this.teams.status() === 'ready' &&
        !this.teams.hasTeams() &&
        !this.router.url.startsWith(ONBOARDING_PATH)
      ) {
        void this.router.navigateByUrl(ONBOARDING_PATH);
      }
    });
  }

  protected onTeamChange(event: Event): void {
    const select = event.target as HTMLSelectElement | null;
    if (select?.value) {
      this.teams.setActiveTeam(select.value);
    }
  }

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
