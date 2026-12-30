import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import type { Subscription } from 'rxjs';
import type { Team, TeamMember, TeamRole } from '@finteam/contracts';
import { ActiveTeamService, ApiClient, isApiError } from '@finteam/http-client';

type MembersState = 'idle' | 'loading' | 'ok' | 'error';
type InvitationState = 'idle' | 'submitting' | 'created' | 'error';
type CopyState = 'idle' | 'copied' | 'error';

@Component({
  selector: 'app-equipo-remote',
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  private readonly api = inject(ApiClient);
  private readonly activeTeamService = inject(ActiveTeamService);
  private readonly destroyRef = inject(DestroyRef);

  private requestSubscription: Subscription | undefined;
  private invitationSubscription: Subscription | undefined;
  private loadSequence = 0;
  private readonly dateFormatter = new Intl.DateTimeFormat('es', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  protected readonly activeTeam = this.activeTeamService.activeTeam;
  protected readonly canInvite = computed(() => this.activeTeam()?.role === 'ADMIN');
  protected readonly state = signal<MembersState>('idle');
  protected readonly members = signal<TeamMember[]>([]);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly invitationState = signal<InvitationState>('idle');
  protected readonly invitationEmail = signal('');
  protected readonly invitationLink = signal<string | null>(null);
  protected readonly invitationEmailCreated = signal<string | null>(null);
  protected readonly invitationExpiresAt = signal<string | null>(null);
  protected readonly invitationError = signal<string | null>(null);
  protected readonly copyState = signal<CopyState>('idle');

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.requestSubscription?.unsubscribe();
      this.invitationSubscription?.unsubscribe();
    });

    effect(() => {
      const team = this.activeTeam();
      untracked(() => {
        this.loadMembers(team);
        this.resetInvitation();
      });
    });
  }

  protected retry(): void {
    this.loadMembers(this.activeTeam());
  }

  protected onInvitationEmailInput(event: Event): void {
    this.invitationEmail.set((event.target as HTMLInputElement).value);
  }

  protected submitInvitation(event: Event): void {
    event.preventDefault();
    const team = this.activeTeam();
    if (!team || team.role !== 'ADMIN' || this.invitationState() === 'submitting') {
      return;
    }

    const email = this.invitationEmail().trim();
    if (!email) {
      this.invitationLink.set(null);
      this.invitationError.set('Indica el correo de la persona invitada.');
      this.invitationState.set('error');
      return;
    }

    this.invitationSubscription?.unsubscribe();
    this.invitationState.set('submitting');
    this.invitationError.set(null);
    this.invitationLink.set(null);
    this.invitationEmailCreated.set(null);
    this.invitationExpiresAt.set(null);
    this.copyState.set('idle');

    this.invitationSubscription = this.api.createInvitation(team.id, email).subscribe({
      next: (invitation) => {
        this.invitationEmail.set('');
        this.invitationEmailCreated.set(invitation.email);
        this.invitationExpiresAt.set(this.formatDate(invitation.expiresAt));
        this.invitationLink.set(invitation.link);
        this.invitationState.set('created');
        this.copyState.set('idle');
      },
      error: (error: unknown) => {
        this.invitationError.set(
          isApiError(error)
            ? error.detail
            : 'No se pudo generar la invitación. Inténtalo de nuevo.',
        );
        this.invitationState.set('error');
      },
    });
  }

  protected async copyInvitationLink(): Promise<void> {
    const link = this.invitationLink();
    if (!link) {
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      this.copyState.set('copied');
    } catch {
      this.copyState.set('error');
    }
  }

  protected roleLabel(role: TeamRole): string {
    return role === 'ADMIN' ? 'Administrador' : 'Integrante';
  }

  protected joinedLabel(joinedAt: string): string {
    return this.formatDate(joinedAt);
  }

  private formatDate(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : this.dateFormatter.format(date);
  }

  protected initials(name: string): string {
    const parts = name
      .trim()
      .split(/\s+/)
      .filter((part) => part.length > 0);
    const letters = parts.slice(0, 2).map((part) => part.charAt(0).toUpperCase());
    return letters.join('') || '?';
  }

  private resetInvitation(): void {
    this.invitationSubscription?.unsubscribe();
    this.invitationSubscription = undefined;
    this.invitationState.set('idle');
    this.invitationEmail.set('');
    this.invitationLink.set(null);
    this.invitationEmailCreated.set(null);
    this.invitationExpiresAt.set(null);
    this.invitationError.set(null);
    this.copyState.set('idle');
  }

  private loadMembers(team: Team | null): void {
    const sequence = ++this.loadSequence;
    this.requestSubscription?.unsubscribe();
    this.requestSubscription = undefined;
    this.members.set([]);
    this.errorMessage.set(null);

    if (!team) {
      this.state.set('idle');
      return;
    }

    this.state.set('loading');
    this.requestSubscription = this.api.teamMembers(team.id).subscribe({
      next: (members) => {
        if (sequence !== this.loadSequence) {
          return;
        }
        this.members.set(members);
        this.state.set('ok');
      },
      error: (error: unknown) => {
        if (sequence !== this.loadSequence) {
          return;
        }
        this.errorMessage.set(
          isApiError(error)
            ? error.detail
            : 'No se pudieron cargar los integrantes. Inténtalo de nuevo.',
        );
        this.state.set('error');
      },
    });
  }
}
