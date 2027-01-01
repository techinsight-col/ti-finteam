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
import { firstValueFrom, type Subscription } from 'rxjs';
import type {
  InvitationStatus,
  Team,
  TeamInvitation,
  TeamMember,
  TeamRole,
} from '@finteam/contracts';
import { ActiveTeamService, ApiClient, isApiError } from '@finteam/http-client';

type MembersState = 'idle' | 'loading' | 'ok' | 'error';
type InvitationState = 'idle' | 'submitting' | 'created' | 'error';
type InvitationsState = 'idle' | 'loading' | 'ok' | 'error';
type CopyState = 'idle' | 'copied' | 'error';

function roleRank(role: TeamRole): number {
  return role === 'ADMIN' ? 0 : 1;
}

function compareMembers(a: TeamMember, b: TeamMember): number {
  const byRole = roleRank(a.role) - roleRank(b.role);
  if (byRole !== 0) {
    return byRole;
  }
  const byJoinedAt = a.joinedAt.localeCompare(b.joinedAt);
  if (byJoinedAt !== 0) {
    return byJoinedAt;
  }
  return a.name.localeCompare(b.name, 'es');
}

const INVITATION_STATUS_LABELS: Record<InvitationStatus, string> = {
  PENDIENTE: 'Pendiente',
  ACEPTADA: 'Aceptada',
  RECHAZADA: 'Rechazada',
  EXPIRADA: 'Expirada',
  CANCELADA: 'Cancelada',
};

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
  private invitationsSubscription: Subscription | undefined;
  private cancelSubscription: Subscription | undefined;
  private roleChangeSubscription: Subscription | undefined;
  private removeSubscription: Subscription | undefined;
  private leaveSubscription: Subscription | undefined;
  private loadSequence = 0;
  private invitationsLoadSequence = 0;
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
  protected readonly invitationsState = signal<InvitationsState>('idle');
  protected readonly invitations = signal<TeamInvitation[]>([]);
  protected readonly invitationsError = signal<string | null>(null);
  protected readonly cancellingInvitationId = signal<string | null>(null);
  protected readonly cancelError = signal<string | null>(null);
  protected readonly changingMemberId = signal<string | null>(null);
  protected readonly roleChangeError = signal<string | null>(null);
  protected readonly confirmingRemovalId = signal<string | null>(null);
  protected readonly removingMemberId = signal<string | null>(null);
  protected readonly removeError = signal<string | null>(null);
  protected readonly currentUserId = signal<string | null>(null);
  protected readonly confirmingLeave = signal(false);
  protected readonly leaving = signal(false);
  protected readonly leaveError = signal<string | null>(null);
  protected readonly isOnlyMember = computed(
    () => this.activeTeam() !== null && this.members().length === 1,
  );

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.requestSubscription?.unsubscribe();
      this.invitationSubscription?.unsubscribe();
      this.invitationsSubscription?.unsubscribe();
      this.cancelSubscription?.unsubscribe();
      this.roleChangeSubscription?.unsubscribe();
      this.removeSubscription?.unsubscribe();
      this.leaveSubscription?.unsubscribe();
    });

    effect(() => {
      const team = this.activeTeam();
      untracked(() => {
        this.loadMembers(team);
        this.resetInvitation();
        this.loadInvitations(team);
        this.resetLeave();
      });
    });
  }

  protected retry(): void {
    this.loadMembers(this.activeTeam());
  }

  protected retryInvitations(): void {
    this.loadInvitations(this.activeTeam());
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
        this.loadInvitations(team);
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

  protected onRoleChange(member: TeamMember, event: Event): void {
    const select = event.target as HTMLSelectElement;
    const role: TeamRole = select.value === 'ADMIN' ? 'ADMIN' : 'INTEGRANTE';
    this.changeMemberRole(member, role, select);
  }

  private changeMemberRole(member: TeamMember, role: TeamRole, select: HTMLSelectElement): void {
    const team = this.activeTeam();
    if (
      !team ||
      team.role !== 'ADMIN' ||
      this.changingMemberId() !== null ||
      member.role === role
    ) {
      select.value = member.role;
      return;
    }

    this.roleChangeSubscription?.unsubscribe();
    this.changingMemberId.set(member.id);
    this.roleChangeError.set(null);

    this.roleChangeSubscription = this.api.updateMemberRole(team.id, member.id, role).subscribe({
      next: (updated) => {
        this.members.update((items) =>
          items.map((item) => (item.id === updated.id ? updated : item)).sort(compareMembers),
        );
        this.changingMemberId.set(null);
      },
      error: (error: unknown) => {
        select.value = member.role;
        this.roleChangeError.set(
          isApiError(error) ? error.detail : 'No se pudo cambiar el rol. Int\u00e9ntalo de nuevo.',
        );
        this.changingMemberId.set(null);
      },
    });
  }

  protected requestRemoval(member: TeamMember): void {
    if (
      !this.canInvite() ||
      this.removingMemberId() !== null ||
      this.confirmingRemovalId() !== null
    ) {
      return;
    }
    this.removeError.set(null);
    this.confirmingRemovalId.set(member.id);
  }

  protected cancelRemoval(): void {
    if (this.removingMemberId() !== null) {
      return;
    }
    this.confirmingRemovalId.set(null);
  }

  protected confirmRemoval(member: TeamMember): void {
    const team = this.activeTeam();
    if (
      !team ||
      team.role !== 'ADMIN' ||
      this.removingMemberId() !== null ||
      this.confirmingRemovalId() !== member.id
    ) {
      return;
    }

    this.removeSubscription?.unsubscribe();
    this.removingMemberId.set(member.id);
    this.removeError.set(null);

    this.removeSubscription = this.api.removeMember(team.id, member.id).subscribe({
      next: () => {
        this.members.update((items) => items.filter((item) => item.id !== member.id));
        this.removingMemberId.set(null);
        this.confirmingRemovalId.set(null);
      },
      error: (error: unknown) => {
        this.removeError.set(
          isApiError(error)
            ? error.detail
            : 'No se pudo retirar al integrante. Int\u00e9ntalo de nuevo.',
        );
        this.removingMemberId.set(null);
        this.confirmingRemovalId.set(null);
      },
    });
  }

  protected requestLeave(): void {
    if (!this.activeTeam() || this.leaving() || this.confirmingLeave()) {
      return;
    }
    this.leaveError.set(null);
    this.confirmingLeave.set(true);
  }

  protected cancelLeave(): void {
    if (this.leaving()) {
      return;
    }
    this.confirmingLeave.set(false);
  }

  protected async confirmLeave(): Promise<void> {
    const team = this.activeTeam();
    if (!team || this.leaving() || !this.confirmingLeave()) {
      return;
    }

    this.leaving.set(true);
    this.leaveError.set(null);

    let userId = this.currentUserId();
    if (!userId) {
      try {
        if (typeof this.api.me !== 'function') {
          throw new Error('ApiClient.me no disponible');
        }
        const profile = await firstValueFrom(this.api.me());
        userId = profile.id;
        this.currentUserId.set(userId);
      } catch {
        this.leaveError.set('No se pudo identificar tu usuario. Inténtalo de nuevo.');
        this.leaving.set(false);
        this.confirmingLeave.set(false);
        return;
      }
    }

    if (!this.leaving()) {
      return;
    }

    this.leaveSubscription?.unsubscribe();
    this.leaveSubscription = this.api.leaveTeam(team.id, userId).subscribe({
      next: () => {
        this.leaving.set(false);
        this.confirmingLeave.set(false);
        this.activeTeamService.notifyTeamLeft(team.id);
      },
      error: (error: unknown) => {
        if (isApiError(error) && error.code === 'ultimo_administrador') {
          this.leaveError.set(
            'No puedes abandonar el equipo siendo el último administrador. Debes nombrar a otro administrador o cerrar el equipo.',
          );
        } else {
          this.leaveError.set(
            isApiError(error)
              ? error.detail
              : 'No se pudo abandonar el equipo. Inténtalo de nuevo.',
          );
        }
        this.leaving.set(false);
        this.confirmingLeave.set(false);
      },
    });
  }

  protected cancelInvitation(invitation: TeamInvitation): void {
    const team = this.activeTeam();
    if (
      !team ||
      team.role !== 'ADMIN' ||
      invitation.status !== 'PENDIENTE' ||
      this.cancellingInvitationId() !== null
    ) {
      return;
    }

    this.cancelSubscription?.unsubscribe();
    this.cancellingInvitationId.set(invitation.id);
    this.cancelError.set(null);

    this.cancelSubscription = this.api.cancelInvitation(team.id, invitation.id).subscribe({
      next: (updated) => {
        this.invitations.update((items) =>
          items.map((item) =>
            item.id === updated.id
              ? { ...item, status: updated.status, expiresAt: updated.expiresAt }
              : item,
          ),
        );
        this.cancellingInvitationId.set(null);
      },
      error: (error: unknown) => {
        this.cancelError.set(
          isApiError(error)
            ? error.detail
            : 'No se pudo cancelar la invitación. Inténtalo de nuevo.',
        );
        this.cancellingInvitationId.set(null);
      },
    });
  }

  protected statusLabel(status: InvitationStatus): string {
    return INVITATION_STATUS_LABELS[status];
  }

  protected roleLabel(role: TeamRole): string {
    return role === 'ADMIN' ? 'Administrador' : 'Integrante';
  }

  protected joinedLabel(joinedAt: string): string {
    return this.formatDate(joinedAt);
  }

  protected formatDate(value: string): string {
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

  private resetLeave(): void {
    this.leaveSubscription?.unsubscribe();
    this.leaveSubscription = undefined;
    this.confirmingLeave.set(false);
    this.leaving.set(false);
    this.leaveError.set(null);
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

  private loadInvitations(team: Team | null): void {
    const sequence = ++this.invitationsLoadSequence;
    this.invitationsSubscription?.unsubscribe();
    this.invitationsSubscription = undefined;
    this.cancelSubscription?.unsubscribe();
    this.cancelSubscription = undefined;
    this.invitations.set([]);
    this.invitationsError.set(null);
    this.cancelError.set(null);
    this.cancellingInvitationId.set(null);

    if (!team || team.role !== 'ADMIN') {
      this.invitationsState.set('idle');
      return;
    }

    this.invitationsState.set('loading');
    this.invitationsSubscription = this.api.teamInvitations(team.id).subscribe({
      next: (invitations) => {
        if (sequence !== this.invitationsLoadSequence) {
          return;
        }
        this.invitations.set(invitations);
        this.invitationsState.set('ok');
      },
      error: (error: unknown) => {
        if (sequence !== this.invitationsLoadSequence) {
          return;
        }
        this.invitationsError.set(
          isApiError(error)
            ? error.detail
            : 'No se pudieron cargar las invitaciones. Inténtalo de nuevo.',
        );
        this.invitationsState.set('error');
      },
    });
  }

  private loadMembers(team: Team | null): void {
    const sequence = ++this.loadSequence;
    this.requestSubscription?.unsubscribe();
    this.requestSubscription = undefined;
    this.members.set([]);
    this.errorMessage.set(null);
    this.roleChangeSubscription?.unsubscribe();
    this.roleChangeSubscription = undefined;
    this.changingMemberId.set(null);
    this.roleChangeError.set(null);
    this.removeSubscription?.unsubscribe();
    this.removeSubscription = undefined;
    this.confirmingRemovalId.set(null);
    this.removingMemberId.set(null);
    this.removeError.set(null);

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
