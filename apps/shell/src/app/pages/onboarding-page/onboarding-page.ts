import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { isApiError } from '@finteam/http-client';
import { DEFAULT_AUTHENTICATED_ROUTE } from '../../auth/auth-session';
import { TeamsService } from '../../teams/teams.service';
import { extractInvitationToken, invitationPath } from './invitation-link';

@Component({
  selector: 'app-onboarding-page',
  templateUrl: './onboarding-page.html',
  styleUrl: './onboarding-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OnboardingPage {
  private readonly teams = inject(TeamsService);
  private readonly router = inject(Router);

  protected readonly name = signal('');
  protected readonly submitting = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly inviteLink = signal('');
  protected readonly inviteError = signal<string | null>(null);

  protected onNameInput(event: Event): void {
    const target = event.target as HTMLInputElement | null;
    this.name.set(target?.value ?? '');
    if (this.errorMessage()) {
      this.errorMessage.set(null);
    }
  }

  protected onInviteLinkInput(event: Event): void {
    const target = event.target as HTMLInputElement | null;
    this.inviteLink.set(target?.value ?? '');
    if (this.inviteError()) {
      this.inviteError.set(null);
    }
  }

  protected async openInvitation(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const token = extractInvitationToken(this.inviteLink());
    if (!token) {
      this.inviteError.set('Pega un enlace de invitación válido.');
      return;
    }

    this.inviteError.set(null);
    await this.router.navigateByUrl(invitationPath(token));
  }

  protected async createTeam(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (this.submitting()) {
      return;
    }

    const name = this.name().trim();
    if (name.length < 3 || name.length > 60) {
      this.errorMessage.set('El nombre del equipo debe tener entre 3 y 60 caracteres.');
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set(null);
    try {
      await this.teams.createTeam(name);
      await this.router.navigateByUrl(DEFAULT_AUTHENTICATED_ROUTE);
    } catch (error) {
      this.errorMessage.set(this.describeError(error));
    } finally {
      this.submitting.set(false);
    }
  }

  private describeError(error: unknown): string {
    if (!isApiError(error)) {
      return 'No se pudo crear el equipo. Inténtalo de nuevo.';
    }
    if (error.status === 409 && error.code === 'limite_equipos') {
      return 'Ya alcanzaste el máximo de 5 equipos activos.';
    }
    if (error.status === 400) {
      return (
        error.errors?.[0]?.message ?? 'El nombre del equipo debe tener entre 3 y 60 caracteres.'
      );
    }
    return error.detail || 'No se pudo crear el equipo. Inténtalo de nuevo.';
  }
}
