import { TestBed } from '@angular/core/testing';
import type { Team } from '@finteam/contracts';
import { ActiveTeamService, ApiClient, ApiError } from '@finteam/http-client';
import { Observable, of, throwError } from 'rxjs';
import { AUTH_STORAGE_KEYS } from '../auth/auth-session';
import { AUTH_STORAGE, type KeyValueStorage } from '../auth/auth.tokens';
import { TeamsService } from './teams.service';

class MemoryStorage implements KeyValueStorage {
  readonly values = new Map<string, string>();
  fail = false;

  getItem(key: string): string | null {
    if (this.fail) {
      throw new Error('storage bloqueado');
    }
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.fail) {
      throw new Error('storage bloqueado');
    }
    this.values.set(key, value);
  }

  removeItem(key: string): void {
    if (this.fail) {
      throw new Error('storage bloqueado');
    }
    this.values.delete(key);
  }
}

const teamA: Team = { id: 'team-a', name: 'Hogar', status: 'ACTIVO', role: 'ADMIN' };
const teamB: Team = { id: 'team-b', name: 'Pareja', status: 'ACTIVO', role: 'INTEGRANTE' };

describe('TeamsService', () => {
  let storage: MemoryStorage;
  let myTeams: ReturnType<typeof vi.fn<() => Observable<Team[]>>>;
  let createTeam: ReturnType<typeof vi.fn<(name: string) => Observable<Team>>>;

  beforeEach(() => {
    storage = new MemoryStorage();
    myTeams = vi.fn<() => Observable<Team[]>>(() => of([teamA, teamB]));
    createTeam = vi.fn<(name: string) => Observable<Team>>((name) =>
      of<Team>({ id: 'team-new', name, status: 'ACTIVO', role: 'ADMIN' }),
    );
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiClient, useValue: { myTeams, createTeam } },
        { provide: AUTH_STORAGE, useValue: storage },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('carga una sola vez aunque haya peticiones concurrentes y restaura el equipo activo guardado', async () => {
    storage.values.set(AUTH_STORAGE_KEYS.activeTeam, teamB.id);
    const service = TestBed.inject(TeamsService);

    await Promise.all([service.ensureLoaded(), service.ensureLoaded()]);

    expect(myTeams).toHaveBeenCalledTimes(1);
    expect(service.status()).toBe('ready');
    expect(service.teams()).toEqual([teamA, teamB]);
    expect(service.activeTeam()).toEqual(teamB);
    expect(storage.getItem(AUTH_STORAGE_KEYS.activeTeam)).toBe(teamB.id);
    expect(TestBed.inject(ActiveTeamService).activeTeam()).toEqual(teamB);
  });

  it('usa el primer equipo si el equipo activo guardado ya no es válido', async () => {
    storage.values.set(AUTH_STORAGE_KEYS.activeTeam, 'equipo-eliminado');
    const service = TestBed.inject(TeamsService);

    await service.ensureLoaded();

    expect(service.activeTeam()).toEqual(teamA);
    expect(storage.getItem(AUTH_STORAGE_KEYS.activeTeam)).toBe(teamA.id);
    expect(TestBed.inject(ActiveTeamService).activeTeam()).toEqual(teamA);
  });

  it('cambia el equipo activo, lo persiste y notifica al contexto compartido', async () => {
    const service = TestBed.inject(TeamsService);
    const shared = TestBed.inject(ActiveTeamService);
    await service.ensureLoaded();

    expect(service.setActiveTeam(teamB.id)).toBe(true);
    expect(service.activeTeam()).toEqual(teamB);
    expect(storage.getItem(AUTH_STORAGE_KEYS.activeTeam)).toBe(teamB.id);
    expect(shared.activeTeam()).toEqual(teamB);

    expect(service.setActiveTeam('equipo-ajeno')).toBe(false);
    expect(service.activeTeam()).toEqual(teamB);
    expect(shared.activeTeam()).toEqual(teamB);
  });

  it('quita un equipo abandonado no activo sin cambiar el equipo activo', async () => {
    const service = TestBed.inject(TeamsService);
    const shared = TestBed.inject(ActiveTeamService);
    await service.ensureLoaded();

    service.removeTeam(teamB.id);

    expect(service.teams()).toEqual([teamA]);
    expect(service.activeTeam()).toEqual(teamA);
    expect(storage.getItem(AUTH_STORAGE_KEYS.activeTeam)).toBe(teamA.id);
    expect(shared.activeTeam()).toEqual(teamA);
  });

  it('al abandonar el equipo activo activa el siguiente y lo persiste', async () => {
    const service = TestBed.inject(TeamsService);
    const shared = TestBed.inject(ActiveTeamService);
    await service.ensureLoaded();

    shared.notifyTeamLeft(teamA.id);

    expect(service.teams()).toEqual([teamB]);
    expect(service.activeTeam()).toEqual(teamB);
    expect(storage.getItem(AUTH_STORAGE_KEYS.activeTeam)).toBe(teamB.id);
    expect(shared.activeTeam()).toEqual(teamB);
    expect(service.hasTeams()).toBe(true);
  });

  it('al abandonar el último equipo deja el estado vacío para el onboarding', async () => {
    myTeams.mockReturnValue(of([teamA]));
    const service = TestBed.inject(TeamsService);
    const shared = TestBed.inject(ActiveTeamService);
    await service.ensureLoaded();

    shared.notifyTeamLeft(teamA.id);

    expect(service.teams()).toEqual([]);
    expect(service.hasTeams()).toBe(false);
    expect(service.activeTeam()).toBeNull();
    expect(service.activeTeamId()).toBeNull();
    expect(storage.getItem(AUTH_STORAGE_KEYS.activeTeam)).toBeNull();
    expect(shared.activeTeam()).toBeNull();
  });

  it('deja el equipo activo vacío cuando el usuario no tiene equipos', async () => {
    storage.values.set(AUTH_STORAGE_KEYS.activeTeam, 'equipo-antiguo');
    myTeams.mockReturnValue(of([]));
    const service = TestBed.inject(TeamsService);

    await service.ensureLoaded();

    expect(service.hasTeams()).toBe(false);
    expect(service.activeTeam()).toBeNull();
    expect(storage.getItem(AUTH_STORAGE_KEYS.activeTeam)).toBeNull();
  });

  it('crea un equipo, lo añade a la lista y lo deja activo', async () => {
    myTeams.mockReturnValue(of([]));
    const service = TestBed.inject(TeamsService);
    await service.ensureLoaded();

    const created = await service.createTeam('Hogar');

    expect(created).toEqual({
      id: 'team-new',
      name: 'Hogar',
      status: 'ACTIVO',
      role: 'ADMIN',
    });
    expect(service.teams()).toEqual([created]);
    expect(service.activeTeam()).toEqual(created);
    expect(storage.getItem(AUTH_STORAGE_KEYS.activeTeam)).toBe('team-new');
  });

  it('mantiene el equipo activo en memoria aunque el almacenamiento local falle', async () => {
    storage.fail = true;
    const service = TestBed.inject(TeamsService);

    await service.ensureLoaded();
    const created = await service.createTeam('Hogar');

    expect(service.activeTeam()).toEqual(created);
  });

  it('reinicia el estado al cerrar sesión e ignora cargas en curso obsoletas', async () => {
    let resolveTeams: ((teams: Team[]) => void) | undefined;
    myTeams.mockReturnValue(
      new Observable<Team[]>((subscriber) => {
        resolveTeams = (teams) => {
          subscriber.next(teams);
          subscriber.complete();
        };
      }),
    );
    const service = TestBed.inject(TeamsService);

    const loading = service.ensureLoaded();
    service.reset();
    resolveTeams?.([teamA]);
    await loading;

    expect(service.status()).toBe('idle');
    expect(service.teams()).toEqual([]);
    expect(service.activeTeam()).toBeNull();
    expect(TestBed.inject(ActiveTeamService).activeTeam()).toBeNull();

    myTeams.mockReturnValue(of([teamB]));
    await service.ensureLoaded();
    expect(service.activeTeam()).toEqual(teamB);
  });

  it('expone el error de carga cuando falla la consulta de equipos', async () => {
    myTeams.mockReturnValue(
      throwError(
        () =>
          new ApiError({
            kind: 'http',
            status: 503,
            title: 'Servicio de datos no disponible',
            detail: 'No se pudo acceder a los datos en este momento.',
          }),
      ),
    );
    const service = TestBed.inject(TeamsService);

    await service.ensureLoaded();

    expect(service.status()).toBe('error');
    expect(service.errorMessage()).toContain('No se pudo acceder a los datos');
    expect(TestBed.inject(ActiveTeamService).activeTeam()).toBeNull();
  });

  it('incorpora un equipo aceptado y lo deja activo aunque la lista aún no se cargue', async () => {
    const invited: Team = {
      id: 'team-invitado',
      name: 'Equipo invitado',
      status: 'ACTIVO',
      role: 'INTEGRANTE',
    };
    const service = TestBed.inject(TeamsService);

    service.activateTeam(invited);

    expect(service.teams()).toEqual([invited]);
    expect(service.activeTeam()).toEqual(invited);
    expect(service.status()).toBe('idle');
    expect(storage.getItem(AUTH_STORAGE_KEYS.activeTeam)).toBe(invited.id);
    expect(TestBed.inject(ActiveTeamService).activeTeam()).toEqual(invited);

    myTeams.mockReturnValue(of([teamA, invited]));
    await service.ensureLoaded();

    expect(service.teams()).toEqual([teamA, invited]);
    expect(service.activeTeam()).toEqual(invited);
    expect(service.status()).toBe('ready');
  });

  it('actualiza el nombre del equipo y avisa al contexto compartido cuando se renombra', async () => {
    const service = TestBed.inject(TeamsService);
    const shared = TestBed.inject(ActiveTeamService);
    await service.ensureLoaded();

    const renamed: Team = { ...teamA, name: 'Hogar Renombrado' };
    shared.notifyTeamRenamed(renamed);

    expect(service.teams()).toEqual([renamed, teamB]);
    expect(service.activeTeam()).toEqual(renamed);
    expect(shared.activeTeam()).toEqual(renamed);
    expect(storage.getItem(AUTH_STORAGE_KEYS.activeTeam)).toBe(teamA.id);

    const renamedNotActive: Team = { ...teamB, name: 'Pareja Renombrada' };
    shared.notifyTeamRenamed(renamedNotActive);
    expect(service.teams()).toEqual([renamed, renamedNotActive]);
    expect(service.activeTeam()).toEqual(renamed);
    expect(shared.activeTeam()).toEqual(renamed);
  });

  it('ignora el renombrado de un equipo que no está en la lista', async () => {
    const service = TestBed.inject(TeamsService);
    const shared = TestBed.inject(ActiveTeamService);
    await service.ensureLoaded();

    shared.notifyTeamRenamed({
      id: 'equipo-ajeno',
      name: 'Ajeno',
      status: 'ACTIVO',
      role: 'INTEGRANTE',
    });

    expect(service.teams()).toEqual([teamA, teamB]);
    expect(shared.activeTeam()).toEqual(teamA);
  });

  it('actualiza el equipo existente y lo activa sin duplicarlo cuando la lista ya está lista', async () => {
    const service = TestBed.inject(TeamsService);
    await service.ensureLoaded();

    const updated: Team = { ...teamB, name: 'Pareja actualizada' };
    service.activateTeam(updated);

    expect(service.teams()).toEqual([teamA, updated]);
    expect(service.activeTeam()).toEqual(updated);
    expect(service.status()).toBe('ready');
    expect(storage.getItem(AUTH_STORAGE_KEYS.activeTeam)).toBe(teamB.id);
  });
});
