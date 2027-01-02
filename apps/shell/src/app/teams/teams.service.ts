import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import type { Team } from '@finteam/contracts';
import { ActiveTeamService, ApiClient, isApiError } from '@finteam/http-client';
import { firstValueFrom } from 'rxjs';
import { AUTH_STORAGE_KEYS } from '../auth/auth-session';
import { AUTH_STORAGE } from '../auth/auth.tokens';

export const ONBOARDING_PATH = '/onboarding';

export type TeamsStatus = 'idle' | 'loading' | 'ready' | 'error';

@Injectable({ providedIn: 'root' })
export class TeamsService {
  private readonly api = inject(ApiClient);
  private readonly storage = inject(AUTH_STORAGE);
  private readonly activeTeamContext = inject(ActiveTeamService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly teamsState = signal<Team[]>([]);
  private readonly activeTeamIdState = signal<string | null>(null);
  private readonly statusState = signal<TeamsStatus>('idle');
  private readonly errorMessageState = signal<string | null>(null);
  private loadPromise: Promise<void> | null = null;
  private loadVersion = 0;

  readonly teams = this.teamsState.asReadonly();
  readonly activeTeamId = this.activeTeamIdState.asReadonly();
  readonly status = this.statusState.asReadonly();
  readonly errorMessage = this.errorMessageState.asReadonly();
  readonly hasTeams = computed(() => this.teamsState().length > 0);
  readonly activeTeam = computed(() => {
    const activeId = this.activeTeamIdState();
    if (!activeId) {
      return null;
    }
    return this.teamsState().find((team) => team.id === activeId) ?? null;
  });

  constructor() {
    const unsubscribeLeft = this.activeTeamContext.onTeamLeft((teamId) => {
      this.removeTeam(teamId);
    });
    const unsubscribeRenamed = this.activeTeamContext.onTeamRenamed((team) => {
      this.updateTeam(team);
    });
    this.destroyRef.onDestroy(() => {
      unsubscribeLeft();
      unsubscribeRenamed();
    });
  }

  async ensureLoaded(): Promise<void> {
    if (this.statusState() === 'ready') {
      return;
    }
    if (this.loadPromise) {
      return this.loadPromise;
    }

    const request = this.loadTeams(this.loadVersion);
    this.loadPromise = request;
    try {
      await request;
    } finally {
      if (this.loadPromise === request) {
        this.loadPromise = null;
      }
    }
  }

  reset(): void {
    this.loadVersion += 1;
    this.loadPromise = null;
    this.teamsState.set([]);
    this.activeTeamIdState.set(null);
    this.activeTeamContext.setActiveTeam(null);
    this.statusState.set('idle');
    this.errorMessageState.set(null);
    this.removeStoredActiveTeam();
  }

  async createTeam(name: string): Promise<Team> {
    const team = await firstValueFrom(this.api.createTeam(name));
    this.teamsState.update((teams) => [...teams.filter((item) => item.id !== team.id), team]);
    this.statusState.set('ready');
    this.errorMessageState.set(null);
    this.setActiveTeam(team.id);
    return team;
  }

  /**
   * Incorpora el equipo recién aceptado y lo deja como equipo activo. Si la
   * lista aún no estaba cargada, el guard de equipos la completará al navegar
   * y conservará este equipo como activo.
   */
  activateTeam(team: Team): void {
    this.teamsState.update((teams) => [...teams.filter((item) => item.id !== team.id), team]);
    this.setActiveTeam(team.id);
    if (this.statusState() === 'ready') {
      this.errorMessageState.set(null);
    }
  }

  setActiveTeam(teamId: string): boolean {
    const team = this.teamsState().find((item) => item.id === teamId);
    if (!team) {
      return false;
    }

    this.activeTeamIdState.set(team.id);
    this.activeTeamContext.setActiveTeam(team);
    this.persistActiveTeam(team.id);
    return true;
  }

  /**
   * Actualiza un equipo de la lista tras renombrarlo (US-1.16). Si es el
   * equipo activo, notifica al contexto compartido para que los remotos
   * muestren el nombre nuevo sin recargar.
   */
  updateTeam(team: Team): void {
    const teams = this.teamsState();
    if (!teams.some((item) => item.id === team.id)) {
      return;
    }
    this.teamsState.set(teams.map((item) => (item.id === team.id ? team : item)));
    if (this.activeTeamIdState() === team.id) {
      this.activeTeamContext.setActiveTeam(team);
    }
  }

  /**
   * Quita un equipo de la lista tras abandonarlo (US-1.15). Si era el equipo
   * activo, activa el siguiente disponible o deja el estado vacío para que el
   * Shell lleve al onboarding.
   */
  removeTeam(teamId: string): void {
    const teams = this.teamsState();
    const index = teams.findIndex((team) => team.id === teamId);
    if (index === -1) {
      return;
    }

    const remaining = teams.filter((team) => team.id !== teamId);
    this.teamsState.set(remaining);

    if (this.activeTeamIdState() !== teamId) {
      return;
    }

    const next = remaining[Math.min(index, remaining.length - 1)] ?? null;
    if (next) {
      this.setActiveTeam(next.id);
      return;
    }

    this.activeTeamIdState.set(null);
    this.activeTeamContext.setActiveTeam(null);
    this.removeStoredActiveTeam();
  }

  private async loadTeams(version: number): Promise<void> {
    this.statusState.set('loading');
    this.errorMessageState.set(null);

    try {
      const teams = await firstValueFrom(this.api.myTeams());
      if (version !== this.loadVersion) {
        return;
      }
      this.teamsState.set(teams);
      this.restoreActiveTeam(teams);
      this.statusState.set('ready');
    } catch (error) {
      if (version !== this.loadVersion) {
        return;
      }
      this.teamsState.set([]);
      this.activeTeamIdState.set(null);
      this.activeTeamContext.setActiveTeam(null);
      this.errorMessageState.set(
        isApiError(error) ? error.detail : 'No se pudieron cargar tus equipos. Inténtalo de nuevo.',
      );
      this.statusState.set('error');
    }
  }

  private restoreActiveTeam(teams: readonly Team[]): void {
    const stored = this.readStoredActiveTeam();
    const selected = teams.find((team) => team.id === stored) ?? teams[0] ?? null;

    if (selected) {
      this.setActiveTeam(selected.id);
      return;
    }

    this.activeTeamIdState.set(null);
    this.activeTeamContext.setActiveTeam(null);
    this.removeStoredActiveTeam();
  }

  private readStoredActiveTeam(): string | null {
    try {
      return this.storage.getItem(AUTH_STORAGE_KEYS.activeTeam);
    } catch {
      return null;
    }
  }

  private persistActiveTeam(teamId: string): void {
    try {
      this.storage.setItem(AUTH_STORAGE_KEYS.activeTeam, teamId);
    } catch {
      // El equipo activo sigue en memoria aunque el almacenamiento no esté disponible.
    }
  }

  private removeStoredActiveTeam(): void {
    try {
      this.storage.removeItem(AUTH_STORAGE_KEYS.activeTeam);
    } catch {
      // Nada que hacer si el almacenamiento no está disponible.
    }
  }
}
