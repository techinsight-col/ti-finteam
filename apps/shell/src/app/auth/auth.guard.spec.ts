import { TestBed } from '@angular/core/testing';
import {
  type ActivatedRouteSnapshot,
  provideRouter,
  Router,
  type RouterStateSnapshot,
  type UrlTree,
} from '@angular/router';
import { TeamsService } from '../teams/teams.service';
import { authGuard, guestGuard, teamsGuard } from './auth.guard';
import { AuthService } from './auth.service';

describe('auth guards', () => {
  let rememberReturnUrl: ReturnType<typeof vi.fn>;
  let router: Router;
  let teams: {
    ensureLoaded: ReturnType<typeof vi.fn>;
    reset: ReturnType<typeof vi.fn>;
    status: ReturnType<typeof vi.fn>;
    hasTeams: ReturnType<typeof vi.fn>;
  };

  function setup(authenticated: boolean): void {
    rememberReturnUrl = vi.fn();
    teams = {
      ensureLoaded: vi.fn(async () => undefined),
      reset: vi.fn(),
      status: vi.fn(() => 'ready'),
      hasTeams: vi.fn(() => true),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: () => authenticated,
            rememberReturnUrl,
          },
        },
        { provide: TeamsService, useValue: teams },
      ],
    });
    router = TestBed.inject(Router);
  }

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('redirige al login y recuerda la ruta protegida si no hay sesión', () => {
    setup(false);

    const result = TestBed.runInInjectionContext(() =>
      authGuard(
        {} as ActivatedRouteSnapshot,
        { url: '/configuracion?tab=equipo' } as RouterStateSnapshot,
      ),
    );

    expect(router.serializeUrl(result as UrlTree)).toBe('/login');
    expect(rememberReturnUrl).toHaveBeenCalledWith('/configuracion?tab=equipo');
  });

  it('permite el acceso a rutas protegidas con sesión activa', () => {
    setup(true);

    const result = TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, { url: '/dashboard' } as RouterStateSnapshot),
    );

    expect(result).toBe(true);
    expect(rememberReturnUrl).not.toHaveBeenCalled();
  });

  it('envía al dashboard si un usuario autenticado visita el login', () => {
    setup(true);

    const result = TestBed.runInInjectionContext(() =>
      guestGuard({} as ActivatedRouteSnapshot, { url: '/login' } as RouterStateSnapshot),
    );

    expect(router.serializeUrl(result as UrlTree)).toBe('/dashboard');
  });

  it('permite ver el login sin sesión y limpia los equipos en memoria', () => {
    setup(false);

    const result = TestBed.runInInjectionContext(() =>
      guestGuard({} as ActivatedRouteSnapshot, { url: '/login' } as RouterStateSnapshot),
    );

    expect(result).toBe(true);
    expect(teams.reset).toHaveBeenCalledTimes(1);
  });

  it('redirige al onboarding a un usuario autenticado sin equipos', async () => {
    setup(true);
    teams.hasTeams.mockReturnValue(false);

    const result = await TestBed.runInInjectionContext(() =>
      teamsGuard({} as ActivatedRouteSnapshot, { url: '/dashboard' } as RouterStateSnapshot),
    );

    expect(router.serializeUrl(result as UrlTree)).toBe('/onboarding');
    expect(teams.ensureLoaded).toHaveBeenCalledTimes(1);
  });

  it('permite el onboarding sin equipos y lo abandona cuando ya hay equipos', async () => {
    setup(true);
    teams.hasTeams.mockReturnValue(false);
    const onboardingResult = await TestBed.runInInjectionContext(() =>
      teamsGuard({} as ActivatedRouteSnapshot, { url: '/onboarding' } as RouterStateSnapshot),
    );
    expect(onboardingResult).toBe(true);

    teams.hasTeams.mockReturnValue(true);
    const withTeamsResult = await TestBed.runInInjectionContext(() =>
      teamsGuard({} as ActivatedRouteSnapshot, { url: '/onboarding' } as RouterStateSnapshot),
    );
    expect(router.serializeUrl(withTeamsResult as UrlTree)).toBe('/dashboard');
  });

  it('no bloquea la ruta si no se pudieron cargar los equipos', async () => {
    setup(true);
    teams.status.mockReturnValue('error');

    const result = await TestBed.runInInjectionContext(() =>
      teamsGuard({} as ActivatedRouteSnapshot, { url: '/dashboard' } as RouterStateSnapshot),
    );

    expect(result).toBe(true);
  });
});
