import { TestBed } from '@angular/core/testing';
import {
  type ActivatedRouteSnapshot,
  provideRouter,
  Router,
  type RouterStateSnapshot,
  type UrlTree,
} from '@angular/router';
import { authGuard, guestGuard } from './auth.guard';
import { AuthService } from './auth.service';

describe('auth guards', () => {
  let rememberReturnUrl: ReturnType<typeof vi.fn>;
  let router: Router;

  function setup(authenticated: boolean): void {
    rememberReturnUrl = vi.fn();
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

  it('permite ver el login sin sesión', () => {
    setup(false);

    const result = TestBed.runInInjectionContext(() =>
      guestGuard({} as ActivatedRouteSnapshot, { url: '/login' } as RouterStateSnapshot),
    );

    expect(result).toBe(true);
  });
});
