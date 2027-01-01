import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import type { InvitationStatus, PublicInvitation } from '@finteam/contracts';
import { ApiClient, isApiError } from '@finteam/http-client';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { TeamsService } from '../../teams/teams.service';
import { invitationPath, isValidInvitationToken } from '../onboarding-page/invitation-link';

type PublicInvitationStatus = Exclude<InvitationStatus, 'PENDIENTE'>;

type PageState = 'loading' | 'ready' | 'not-found' | 'gone' | 'error';

type InvitationAction = 'accept' | 'reject';

const GONE_STATUS_BY_CODE: Readonly<Record<string, PublicInvitationStatus>> = {
  invitacion_expirada: 'EXPIRADA',
  invitacion_cancelada: 'CANCELADA',
  invitacion_aceptada: 'ACEPTADA',
  invitacion_rechazada: 'RECHAZADA',
};

const GONE_MESSAGES: Readonly<Record<PublicInvitationStatus, string>> = {
  EXPIRADA: 'Esta invitación expiró y ya no está disponible.',
  CANCELADA: 'Esta invitación fue cancelada y ya no está disponible.',
  ACEPTADA: 'Esta invitación ya fue aceptada.',
  RECHAZADA: 'Esta invitación ya fue rechazada.',
};

const GONE_TITLES: Readonly<Record<PublicInvitationStatus, string>> = {
  EXPIRADA: 'Invitación expirada',
  CANCELADA: 'Invitación cancelada',
  ACEPTADA: 'Invitación aceptada',
  RECHAZADA: 'Invitación rechazada',
};

@Component({
  selector: 'app-invitation-page',
  templateUrl: './invitation-page.html',
  styleUrl: './invitation-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InvitationPage {
  private readonly api = inject(ApiClient);
  private readonly auth = inject(AuthService);
  private readonly teams = inject(TeamsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly pageState = signal<PageState>('loading');
  protected readonly invitation = signal<PublicInvitation | null>(null);
  protected readonly goneStatus = signal<PublicInvitationStatus | null>(null);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly actionErrorMessage = signal<string | null>(null);
  protected readonly mismatchExpectedEmail = signal<string | null>(null);
  protected readonly responding = signal<InvitationAction | null>(null);
  protected readonly redirectingToGoogle = signal(false);
  protected readonly isAuthenticated = this.auth.isAuthenticated;
  protected readonly authErrorMessage = this.auth.errorMessage;

  private token = '';

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.token = params.get('token') ?? '';
      void this.load(this.token);
    });
  }

  protected goneTitle(): string {
    const status = this.goneStatus();
    return status ? GONE_TITLES[status] : 'Invitación no disponible';
  }

  protected goneMessage(): string {
    const status = this.goneStatus();
    return status ? GONE_MESSAGES[status] : 'Esta invitación ya no está disponible.';
  }

  protected async retry(): Promise<void> {
    await this.load(this.token);
  }

  protected async signInWithGoogle(): Promise<void> {
    if (this.redirectingToGoogle()) {
      return;
    }

    this.redirectingToGoogle.set(true);
    this.auth.rememberReturnUrl(invitationPath(this.token));
    try {
      const started = await this.auth.signInWithGoogle();
      if (!started) {
        this.redirectingToGoogle.set(false);
      }
    } catch {
      this.redirectingToGoogle.set(false);
    }
  }

  protected async signOut(): Promise<void> {
    await this.auth.signOut();
  }

  protected async accept(): Promise<void> {
    await this.respond('accept');
  }

  protected async reject(): Promise<void> {
    await this.respond('reject');
  }

  private async respond(action: InvitationAction): Promise<void> {
    if (this.responding() !== null || this.mismatchExpectedEmail() !== null) {
      return;
    }

    const token = this.token;
    this.responding.set(action);
    this.actionErrorMessage.set(null);

    try {
      if (action === 'accept') {
        const response = await firstValueFrom(this.api.acceptInvitation(token));
        if (this.token !== token) {
          return;
        }
        this.teams.activateTeam(response.team);
        await this.router.navigateByUrl('/dashboard');
      } else {
        await firstValueFrom(this.api.rejectInvitation(token));
        if (this.token !== token) {
          return;
        }
        this.goneStatus.set('RECHAZADA');
        this.pageState.set('gone');
      }
    } catch (error) {
      if (this.token !== token) {
        return;
      }
      this.handleActionError(error);
    } finally {
      if (this.token === token) {
        this.responding.set(null);
      }
    }
  }

  private handleActionError(error: unknown): void {
    if (!isApiError(error)) {
      this.actionErrorMessage.set('No pudimos procesar la invitación. Inténtalo de nuevo.');
      return;
    }

    if (error.status === 404) {
      this.pageState.set('not-found');
      return;
    }

    if (error.status === 410) {
      this.goneStatus.set(this.statusFromCode(error.code));
      this.pageState.set('gone');
      return;
    }

    if (error.status === 403 && error.code === 'correo_no_coincide') {
      this.mismatchExpectedEmail.set(error.maskedEmail ?? this.invitation()?.maskedEmail ?? '');
      return;
    }

    if (error.status === 403 && error.code === 'correo_no_verificado') {
      this.actionErrorMessage.set(
        'Tu correo debe estar verificado para responder a esta invitación.',
      );
      return;
    }

    if (error.status === 409 && error.code === 'equipo_cerrado') {
      this.actionErrorMessage.set('El equipo está cerrado y ya no admite integrantes.');
      return;
    }

    if (error.status === 409 && error.code === 'limite_integrantes') {
      this.actionErrorMessage.set('El equipo alcanzó el máximo de 20 integrantes.');
      return;
    }

    if (error.kind === 'network' || error.kind === 'timeout') {
      this.actionErrorMessage.set(error.detail);
      return;
    }

    if (error.status === 503) {
      this.actionErrorMessage.set(
        'El servicio no está disponible en este momento. Inténtalo más tarde.',
      );
      return;
    }

    this.actionErrorMessage.set(
      error.detail || 'No pudimos procesar la invitación. Inténtalo de nuevo.',
    );
  }

  private async load(token: string): Promise<void> {
    this.invitation.set(null);
    this.goneStatus.set(null);
    this.errorMessage.set(null);
    this.actionErrorMessage.set(null);
    this.mismatchExpectedEmail.set(null);
    this.responding.set(null);

    if (!isValidInvitationToken(token)) {
      this.pageState.set('not-found');
      return;
    }

    this.pageState.set('loading');
    try {
      const invitation = await firstValueFrom(this.api.publicInvitation(token));
      if (this.token !== token) {
        return;
      }
      this.invitation.set(invitation);
      this.pageState.set('ready');
    } catch (error) {
      if (this.token !== token) {
        return;
      }
      if (isApiError(error) && error.status === 404) {
        this.pageState.set('not-found');
        return;
      }
      if (isApiError(error) && error.status === 410) {
        this.goneStatus.set(this.statusFromCode(error.code));
        this.pageState.set('gone');
        return;
      }
      this.errorMessage.set(this.describeError(error));
      this.pageState.set('error');
    }
  }

  private statusFromCode(code: string | undefined): PublicInvitationStatus | null {
    return code ? (GONE_STATUS_BY_CODE[code] ?? null) : null;
  }

  private describeError(error: unknown): string {
    if (!isApiError(error)) {
      return 'No pudimos cargar la invitación. Inténtalo de nuevo.';
    }
    if (error.kind === 'network' || error.kind === 'timeout') {
      return error.detail;
    }
    if (error.status === 503) {
      return 'El servicio no está disponible en este momento. Inténtalo más tarde.';
    }
    return error.detail || 'No pudimos cargar la invitación. Inténtalo de nuevo.';
  }
}
