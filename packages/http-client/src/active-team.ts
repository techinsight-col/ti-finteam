import { Injectable, computed, signal } from '@angular/core';
import type { Team } from '@finteam/contracts';

/** Aviso que un remoto emite cuando su usuario abandonó un equipo. */
export type TeamLeftListener = (teamId: string) => void;

/**
 * Equipo activo compartido entre el Shell y los remotos (US-1.7 y US-1.15).
 *
 * `@finteam/http-client` es un singleton de Native Federation, así que todos
 * los remotos leen el mismo equipo activo y reaccionan al cambio sin recargar
 * la página. El Shell es el único que escribe en este estado; los remotos
 * pueden avisar que el usuario abandonó un equipo para que el Shell actualice
 * la lista, el selector y el equipo activo.
 */
@Injectable({ providedIn: 'root' })
export class ActiveTeamService {
  private readonly activeTeamState = signal<Team | null>(null);
  private readonly teamLeftListeners = new Set<TeamLeftListener>();

  readonly activeTeam = this.activeTeamState.asReadonly();
  readonly activeTeamId = computed(() => this.activeTeamState()?.id ?? null);

  setActiveTeam(team: Team | null): void {
    this.activeTeamState.set(team);
  }

  /** Registra un oyente para cuando un miembro abandona un equipo. */
  onTeamLeft(listener: TeamLeftListener): () => void {
    this.teamLeftListeners.add(listener);
    return () => {
      this.teamLeftListeners.delete(listener);
    };
  }

  /** Notifica a los oyentes que el usuario abandonó el equipo indicado. */
  notifyTeamLeft(teamId: string): void {
    for (const listener of this.teamLeftListeners) {
      listener(teamId);
    }
  }
}
