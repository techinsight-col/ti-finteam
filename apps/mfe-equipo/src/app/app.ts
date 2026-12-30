import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import type { Subscription } from 'rxjs';
import type { Team, TeamMember, TeamRole } from '@finteam/contracts';
import { ActiveTeamService, ApiClient, isApiError } from '@finteam/http-client';

type MembersState = 'idle' | 'loading' | 'ok' | 'error';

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
  private loadSequence = 0;
  private readonly dateFormatter = new Intl.DateTimeFormat('es', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  protected readonly activeTeam = this.activeTeamService.activeTeam;
  protected readonly state = signal<MembersState>('idle');
  protected readonly members = signal<TeamMember[]>([]);
  protected readonly errorMessage = signal<string | null>(null);

  constructor() {
    this.destroyRef.onDestroy(() => this.requestSubscription?.unsubscribe());

    effect(() => {
      const team = this.activeTeam();
      untracked(() => this.loadMembers(team));
    });
  }

  protected retry(): void {
    this.loadMembers(this.activeTeam());
  }

  protected roleLabel(role: TeamRole): string {
    return role === 'ADMIN' ? 'Administrador' : 'Integrante';
  }

  protected joinedLabel(joinedAt: string): string {
    const date = new Date(joinedAt);
    return Number.isNaN(date.getTime()) ? joinedAt : this.dateFormatter.format(date);
  }

  protected initials(name: string): string {
    const parts = name
      .trim()
      .split(/\s+/)
      .filter((part) => part.length > 0);
    const letters = parts.slice(0, 2).map((part) => part.charAt(0).toUpperCase());
    return letters.join('') || '?';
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
