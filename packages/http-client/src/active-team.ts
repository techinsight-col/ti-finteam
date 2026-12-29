import { Injectable, computed, signal } from '@angular/core';
import type { Team } from '@finteam/contracts';

/**
 * Equipo activo compartido entre el Shell y los remotos (US-1.7).
 *
 * `@finteam/http-client` es un singleton de Native Federation, así que todos
 * los remotos leen el mismo equipo activo y reaccionan al cambio sin recargar
 * la página. El Shell es el único que escribe en este estado.
 */
@Injectable({ providedIn: 'root' })
export class ActiveTeamService {
  private readonly activeTeamState = signal<Team | null>(null);

  readonly activeTeam = this.activeTeamState.asReadonly();
  readonly activeTeamId = computed(() => this.activeTeamState()?.id ?? null);

  setActiveTeam(team: Team | null): void {
    this.activeTeamState.set(team);
  }
}
