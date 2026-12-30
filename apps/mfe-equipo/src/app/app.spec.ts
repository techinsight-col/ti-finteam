import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import type { Team, TeamMember } from '@finteam/contracts';
import { ActiveTeamService, ApiClient } from '@finteam/http-client';
import { Subject, of, throwError, type Observable } from 'rxjs';
import { vi } from 'vitest';
import { App } from './app';

const hogar: Team = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Hogar',
  status: 'ACTIVO',
  role: 'ADMIN',
};

const pareja: Team = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Pareja',
  status: 'ACTIVO',
  role: 'INTEGRANTE',
};

const members: TeamMember[] = [
  {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    name: 'Ana Admin',
    email: 'ana@example.com',
    avatar: 'https://example.com/ana.png',
    role: 'ADMIN',
    joinedAt: '2026-12-27T10:00:00.000Z',
  },
  {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    name: 'Beto Integrante',
    email: 'beto@example.com',
    avatar: null,
    role: 'INTEGRANTE',
    joinedAt: '2026-12-27T11:00:00.000Z',
  },
];

describe('App', () => {
  let teamMembers: ReturnType<typeof vi.fn>;
  let activeTeam: ActiveTeamService;

  beforeEach(async () => {
    teamMembers = vi.fn(() => of(members));
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        {
          provide: ApiClient,
          useValue: {
            teamMembers,
          },
        },
      ],
    }).compileComponents();

    activeTeam = TestBed.inject(ActiveTeamService);
  });

  it('should create the equipo remote', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('muestra estado de carga, luego la lista con avatar, rol y fecha de ingreso', () => {
    const pending = new Subject<TeamMember[]>();
    teamMembers.mockReturnValue(pending.asObservable());
    activeTeam.setActiveTeam(hogar);

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(teamMembers).toHaveBeenCalledWith(hogar.id);
    expect(compiled.querySelector('[data-testid="equipo-loading"]')?.textContent).toContain(
      'Cargando integrantes',
    );

    pending.next(members);
    pending.complete();
    fixture.detectChanges();

    expect(compiled.querySelector('[data-testid="equipo-loading"]')).toBeNull();
    const items = Array.from(compiled.querySelectorAll('[data-testid="equipo-member"]'));
    expect(items).toHaveLength(2);
    expect(items[0]?.querySelector('[data-testid="equipo-member-name"]')?.textContent).toContain(
      'Ana Admin',
    );
    expect(items[0]?.querySelector('[data-testid="equipo-member-email"]')?.textContent).toContain(
      'ana@example.com',
    );
    expect(items[0]?.querySelector('[data-testid="equipo-member-role"]')?.textContent).toContain(
      'Administrador',
    );
    expect(items[0]?.querySelector('[data-testid="equipo-member-joined"]')?.textContent).toContain(
      '2026',
    );
    expect(items[0]?.querySelector('img')?.getAttribute('src')).toBe('https://example.com/ana.png');
    expect(items[1]?.querySelector('img')).toBeNull();
    expect(items[1]?.querySelector('.member-card__avatar--fallback')?.textContent).toContain('BI');
    expect(items[1]?.querySelector('[data-testid="equipo-member-role"]')?.textContent).toContain(
      'Integrante',
    );
  });

  it('muestra el estado de error y permite reintentar', () => {
    teamMembers
      .mockReturnValueOnce(throwError(() => new Error('fallo de red')))
      .mockReturnValueOnce(of(members));
    activeTeam.setActiveTeam(hogar);

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('[data-testid="equipo-error"]')?.textContent).toContain(
      'No se pudieron cargar los integrantes',
    );

    compiled.querySelector<HTMLButtonElement>('[data-testid="equipo-retry"]')?.click();
    fixture.detectChanges();

    expect(teamMembers).toHaveBeenCalledTimes(2);
    expect(compiled.querySelector('[data-testid="equipo-error"]')).toBeNull();
    expect(compiled.querySelectorAll('[data-testid="equipo-member"]')).toHaveLength(2);
  });

  it('vuelve a consultar los integrantes cuando cambia el equipo activo', () => {
    const byTeam = new Map<string, Observable<TeamMember[]>>([
      [hogar.id, of(members)],
      [
        pareja.id,
        of([
          {
            id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
            name: 'Carla Pareja',
            email: 'carla@example.com',
            avatar: null,
            role: 'ADMIN',
            joinedAt: '2026-12-28T09:00:00.000Z',
          },
        ]),
      ],
    ]);
    teamMembers.mockImplementation((teamId: string) => byTeam.get(teamId) ?? of([]));
    activeTeam.setActiveTeam(hogar);

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('[data-testid="equipo-members"]')?.textContent).toContain(
      'Ana Admin',
    );

    activeTeam.setActiveTeam(pareja);
    fixture.detectChanges();

    expect(teamMembers).toHaveBeenCalledWith(pareja.id);
    expect(compiled.querySelector('[data-testid="remote-equipo-team"]')?.textContent).toContain(
      'Equipo activo: Pareja',
    );
    expect(compiled.querySelector('[data-testid="equipo-members"]')?.textContent).toContain(
      'Carla Pareja',
    );
    expect(compiled.querySelector('[data-testid="equipo-members"]')?.textContent).not.toContain(
      'Ana Admin',
    );
  });

  it('muestra un aviso sin consultar la API cuando no hay equipo activo', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(teamMembers).not.toHaveBeenCalled();
    expect(compiled.querySelector('[data-testid="remote-equipo-team"]')?.textContent).toContain(
      'Sin equipo activo',
    );
    expect(compiled.querySelector('[data-testid="equipo-empty"]')?.textContent).toContain(
      'Selecciona o crea un equipo',
    );
  });
});
