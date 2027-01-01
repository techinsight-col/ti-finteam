import { Component, computed, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import type { Team } from '@finteam/contracts';
import { ActiveTeamService, ApiClient } from '@finteam/http-client';
import { of } from 'rxjs';
import { App } from './app';
import { routes } from './app.routes';
import type { AuthSession } from './auth/auth-session';
import { AuthService } from './auth/auth.service';
import { REMOTE_COMPONENT_LOADER, type RemoteComponentLoader } from './remote-loader';
import { sections } from './sections';

const activeTeam: Team = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Hogar',
  status: 'ACTIVO',
  role: 'ADMIN',
};

@Component({
  selector: 'app-test-remote',
  template: '<p data-testid="fake-remote">Contenido del remoto de prueba</p>',
})
class TestRemoteComponent {}

describe('App', () => {
  let fixture: ComponentFixture<App>;
  let router: Router;
  let remoteLoader: { load: ReturnType<typeof vi.fn<RemoteComponentLoader['load']>> };
  let session: ReturnType<typeof signal<AuthSession | null>>;
  let signOut: ReturnType<typeof vi.fn>;
  let myTeams: ReturnType<typeof vi.fn>;
  let createTeam: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    remoteLoader = {
      load: vi.fn<RemoteComponentLoader['load']>(async () => TestRemoteComponent),
    };
    myTeams = vi.fn(() => of([activeTeam]));
    createTeam = vi.fn((name: string) =>
      of<Team>({
        id: '22222222-2222-4222-8222-222222222222',
        name,
        status: 'ACTIVO',
        role: 'ADMIN',
      }),
    );
    session = signal<AuthSession | null>({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresAt: Date.now() + 3_600_000,
      user: {
        id: 'user-1',
        email: 'ana@example.com',
        name: 'Ana Prueba',
        avatarUrl: null,
      },
    });
    signOut = vi.fn(async () => {
      session.set(null);
    });

    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        {
          provide: ApiClient,
          useValue: {
            health: () =>
              of({
                status: 'ok',
                version: '0.1.0',
                env: 'dev',
                time: '2026-12-26T12:00:00.000Z',
              }),
            myTeams,
            createTeam,
          },
        },
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: computed(() => session() !== null),
            user: computed(() => session()?.user ?? null),
            errorMessage: signal<string | null>(null).asReadonly(),
            rememberReturnUrl: vi.fn(),
            signInWithGoogle: vi.fn(async () => true),
            signOut,
          },
        },
        { provide: REMOTE_COMPONENT_LOADER, useValue: remoteLoader },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(App);
  });

  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function navigate(url: string): Promise<HTMLElement> {
    await router.navigateByUrl(url);
    fixture.detectChanges();
    await settle();
    return fixture.nativeElement as HTMLElement;
  }

  it('muestra la navegación principal y el botón de agregar movimiento', async () => {
    const element = await navigate('/dashboard');
    const links = Array.from(element.querySelectorAll<HTMLAnchorElement>('.app-nav__link'));

    expect(links).toHaveLength(6);
    expect(links.map((link) => link.textContent?.trim())).toEqual([
      'Dashboard',
      'Movimientos',
      'Recurrentes',
      'Calendario',
      'Equipo',
      'Configuración',
    ]);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/dashboard',
      '/movimientos',
      '/recurrentes',
      '/calendario',
      '/equipo',
      '/configuracion',
    ]);
    expect(element.querySelector('[data-testid="add-movement"]')?.textContent).toContain(
      'Agregar movimiento',
    );
  });

  it('redirige la raíz a Dashboard', async () => {
    const element = await navigate('/');

    expect(router.url).toBe('/dashboard');
    expect(element.querySelector('h1')?.textContent).toContain('Dashboard');
  });

  for (const section of sections) {
    it(`renderiza la sección ${section.label}`, async () => {
      const element = await navigate(`/${section.path}`);

      expect(element.querySelector('h1')?.textContent).toContain(section.label);
      expect(element.querySelector('.page__description')?.textContent).toContain(
        section.description,
      );
      const activeLink = element.querySelector<HTMLAnchorElement>('.app-nav__link--active');
      expect(activeLink?.getAttribute('href')).toBe(`/${section.path}`);
      expect(activeLink?.getAttribute('aria-current')).toBe('page');
    });
  }

  it('carga los remotos solo al navegar a su ruta', async () => {
    await navigate('/recurrentes');
    expect(remoteLoader.load).not.toHaveBeenCalled();

    await navigate('/dashboard');
    expect(remoteLoader.load).toHaveBeenCalledWith('mfe-dashboard');
    expect(fixture.nativeElement.querySelector('[data-testid="fake-remote"]')).toBeTruthy();

    await navigate('/movimientos');
    expect(remoteLoader.load).toHaveBeenCalledWith('mfe-movimientos');

    await navigate('/equipo');
    expect(remoteLoader.load).toHaveBeenCalledWith('mfe-equipo');
  });

  it('muestra un error y reintenta cuando el remoto no está disponible', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    remoteLoader.load
      .mockRejectedValueOnce(new Error('remoto caído'))
      .mockResolvedValueOnce(TestRemoteComponent);

    const element = await navigate('/dashboard');
    expect(element.querySelector('[data-testid="remote-error"]')?.textContent).toContain(
      'No se pudo cargar Dashboard',
    );
    expect(element.querySelector('[data-testid="remote-loading"]')).toBeNull();

    element.querySelector<HTMLButtonElement>('[data-testid="remote-retry"]')?.click();
    fixture.detectChanges();
    await settle();

    expect(remoteLoader.load).toHaveBeenCalledTimes(2);
    expect(element.querySelector('[data-testid="remote-error"]')).toBeNull();
    expect(element.querySelector('[data-testid="fake-remote"]')).toBeTruthy();
    consoleError.mockRestore();
  });

  it('muestra la página 404 y enlaza al inicio para rutas desconocidas', async () => {
    const element = await navigate('/ruta-inexistente');

    expect(element.querySelector('h1')?.textContent).toContain('Página no encontrada');
    const homeLink = element.querySelector<HTMLAnchorElement>('.not-found__link');
    expect(homeLink?.getAttribute('href')).toBe('/');
    expect(homeLink?.textContent).toContain('Volver al inicio');

    homeLink?.click();
    await settle();

    expect(router.url).toBe('/dashboard');
  });

  it('muestra el selector de equipo y cambia el equipo activo sin recargar', async () => {
    const secondTeam: Team = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Pareja',
      status: 'ACTIVO',
      role: 'INTEGRANTE',
    };
    myTeams.mockReturnValue(of([activeTeam, secondTeam]));
    const element = await navigate('/dashboard');
    const select = element.querySelector<HTMLSelectElement>('[data-testid="team-selector"]');
    expect(select).toBeTruthy();
    if (!select) return;

    expect(Array.from(select.options).map((option) => option.textContent?.trim())).toEqual([
      'Hogar',
      'Pareja',
    ]);
    expect(select.value).toBe(activeTeam.id);

    select.value = secondTeam.id;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(TestBed.inject(ActiveTeamService).activeTeam()).toEqual(secondTeam);
    expect(localStorage.getItem('finteam.equipoActivo')).toBe(secondTeam.id);
    expect(myTeams).toHaveBeenCalledTimes(1);
    expect(router.url).toBe('/dashboard');
  });

  it('quita del selector el equipo abandonado y activa el siguiente sin recargar', async () => {
    const secondTeam: Team = {
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Pareja',
      status: 'ACTIVO',
      role: 'INTEGRANTE',
    };
    myTeams.mockReturnValue(of([activeTeam, secondTeam]));
    const element = await navigate('/dashboard');
    const shared = TestBed.inject(ActiveTeamService);

    shared.notifyTeamLeft(activeTeam.id);
    await settle();

    const select = element.querySelector<HTMLSelectElement>('[data-testid="team-selector"]');
    expect(select).toBeTruthy();
    if (!select) return;
    expect(Array.from(select.options).map((option) => option.textContent?.trim())).toEqual([
      'Pareja',
    ]);
    expect(select.value).toBe(secondTeam.id);
    expect(shared.activeTeam()).toEqual(secondTeam);
    expect(localStorage.getItem('finteam.equipoActivo')).toBe(secondTeam.id);
    expect(router.url).toBe('/dashboard');
  });

  it('lleva al onboarding al abandonar el último equipo', async () => {
    const element = await navigate('/dashboard');
    const shared = TestBed.inject(ActiveTeamService);

    expect(element.querySelector('[data-testid="team-selector"]')).toBeTruthy();
    shared.notifyTeamLeft(activeTeam.id);
    await settle();

    expect(router.url).toBe('/onboarding');
    expect(element.querySelector('h1')?.textContent).toContain('Crea tu primer equipo');
    expect(element.querySelector('[data-testid="team-selector"]')).toBeNull();
    expect(localStorage.getItem('finteam.equipoActivo')).toBeNull();
  });

  it('muestra y cierra el aviso del botón agregar movimiento', async () => {
    const element = await navigate('/dashboard');
    const addButton = element.querySelector<HTMLButtonElement>('[data-testid="add-movement"]');

    addButton?.click();
    fixture.detectChanges();
    expect(element.querySelector('.app-notice')?.textContent).toContain('próximo MVP');

    element.querySelector<HTMLButtonElement>('.app-notice__close')?.click();
    fixture.detectChanges();
    expect(element.querySelector('.app-notice')).toBeNull();
  });

  it('muestra el usuario actual y permite cerrar sesión', async () => {
    const element = await navigate('/dashboard');

    expect(element.querySelector('[data-testid="current-user"]')?.textContent).toContain(
      'Ana Prueba',
    );
    const logout = element.querySelector<HTMLButtonElement>('[data-testid="logout"]');
    expect(logout?.getAttribute('aria-label')).toBe('Cerrar sesión');

    logout?.click();
    await settle();

    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('muestra la pantalla de login sin la navegación del Shell cuando no hay sesión', async () => {
    session.set(null);
    const element = await navigate('/login');

    expect(element.querySelector('h1')?.textContent).toContain('Inicia sesión en FinTeam');
    expect(element.querySelector('[data-testid="main-nav"]')).toBeNull();
    expect(element.querySelector('[data-testid="google-login"]')).toBeTruthy();
  });

  it('redirige una ruta protegida al login cuando no hay sesión', async () => {
    session.set(null);
    await navigate('/configuracion');

    expect(router.url).toBe('/login');
  });

  it('muestra el onboarding sin equipos y activa el equipo recién creado', async () => {
    myTeams.mockReturnValue(of([]));
    const element = await navigate('/dashboard');

    expect(router.url).toBe('/onboarding');
    expect(element.querySelector('h1')?.textContent).toContain('Crea tu primer equipo');
    expect(element.querySelector('[data-testid="team-selector"]')).toBeNull();
    expect(element.querySelector('[data-testid="create-team-submit"]')?.textContent).toContain(
      'Crear equipo',
    );

    const input = element.querySelector<HTMLInputElement>('[data-testid="team-name"]');
    expect(input).toBeTruthy();
    if (!input) return;
    input.value = '  Hogar  ';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    element
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    await settle();
    fixture.detectChanges();

    expect(createTeam).toHaveBeenCalledWith('Hogar');
    expect(router.url).toBe('/dashboard');
    expect(localStorage.getItem('finteam.equipoActivo')).toBe(
      '22222222-2222-4222-8222-222222222222',
    );
  });
});
