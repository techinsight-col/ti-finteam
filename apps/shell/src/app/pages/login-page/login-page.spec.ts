import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../auth/auth.service';
import { LoginPage } from './login-page';

describe('LoginPage', () => {
  const errorMessage = signal<string | null>(null);
  const signInWithGoogle = vi.fn<() => Promise<boolean>>();

  beforeEach(() => {
    errorMessage.set(null);
    signInWithGoogle.mockReset();
    TestBed.configureTestingModule({
      imports: [LoginPage],
      providers: [
        {
          provide: AuthService,
          useValue: {
            errorMessage: errorMessage.asReadonly(),
            signInWithGoogle,
          },
        },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  async function createFixture() {
    await TestBed.compileComponents();
    return TestBed.createComponent(LoginPage);
  }

  it('muestra el botón Continuar con Google y los mensajes de error', async () => {
    const fixture = await createFixture();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;

    expect(element.querySelector('h1')?.textContent).toContain('Inicia sesión en FinTeam');
    expect(element.querySelector('[data-testid="google-login"]')?.textContent).toContain(
      'Continuar con Google',
    );
    expect(element.querySelector('[data-testid="login-error"]')).toBeNull();

    errorMessage.set('No se pudo completar el inicio de sesión con Google. Inténtalo de nuevo.');
    fixture.detectChanges();

    expect(element.querySelector('[data-testid="login-error"]')?.textContent).toContain(
      'No se pudo completar',
    );
  });

  it('muestra el estado de carga y bloquea dobles clics mientras redirige', async () => {
    let resolveSignIn: (started: boolean) => void = () => {};
    signInWithGoogle.mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveSignIn = resolve;
      }),
    );
    const fixture = await createFixture();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const button = element.querySelector<HTMLButtonElement>('[data-testid="google-login"]');

    button?.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(button?.disabled).toBe(true);
    expect(button?.getAttribute('aria-busy')).toBe('true');
    expect(button?.textContent).toContain('Redirigiendo a Google');

    button?.click();
    expect(signInWithGoogle).toHaveBeenCalledTimes(1);

    resolveSignIn(true);
    await Promise.resolve();
    fixture.detectChanges();
    expect(button?.disabled).toBe(true);
  });

  it('vuelve a habilitar el botón si no se pudo iniciar la redirección', async () => {
    signInWithGoogle.mockResolvedValue(false);
    const fixture = await createFixture();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const button = element.querySelector<HTMLButtonElement>('[data-testid="google-login"]');

    button?.click();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(signInWithGoogle).toHaveBeenCalledTimes(1);
    expect(button?.disabled).toBe(false);
    expect(button?.textContent).toContain('Continuar con Google');
  });
});
