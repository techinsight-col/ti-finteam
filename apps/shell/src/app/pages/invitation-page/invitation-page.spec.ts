import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import type { PublicInvitation } from '@finteam/contracts';
import { ApiClient, ApiError } from '@finteam/http-client';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { InvitationPage } from './invitation-page';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd';

const summary: PublicInvitation = {
  teamName: 'Hogar Finanzas',
  invitedByName: 'Ana Admin',
  maskedEmail: 'i***@example.com',
  status: 'PENDIENTE',
};

describe('InvitationPage', () => {
  const publicInvitation = vi.fn<(token: string) => ReturnType<ApiClient['publicInvitation']>>();
  const rememberReturnUrl = vi.fn<(url: string) => void>();
  const signInWithGoogle = vi.fn<() => Promise<boolean>>();
  const isAuthenticated = signal(false);
  const errorMessage = signal<string | null>(null);
  let paramMap: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  beforeEach(() => {
    publicInvitation.mockReset();
    rememberReturnUrl.mockReset();
    signInWithGoogle.mockReset();
    isAuthenticated.set(false);
    errorMessage.set(null);
    paramMap = new BehaviorSubject(convertToParamMap({ token: TOKEN }));

    TestBed.configureTestingModule({
      imports: [InvitationPage],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: paramMap.asObservable() },
        },
        { provide: ApiClient, useValue: { publicInvitation } },
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: isAuthenticated.asReadonly(),
            errorMessage: errorMessage.asReadonly(),
            rememberReturnUrl,
            signInWithGoogle,
          },
        },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  async function render() {
    const fixture = TestBed.createComponent(InvitationPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return {
      fixture,
      element: fixture.nativeElement as HTMLElement,
    };
  }

  it('muestra el resumen y ofrece iniciar con Google recordando la misma pantalla', async () => {
    publicInvitation.mockReturnValue(of(summary));
    signInWithGoogle.mockResolvedValue(true);
    const { fixture, element } = await render();

    expect(publicInvitation).toHaveBeenCalledWith(TOKEN);
    expect(element.querySelector('h1')?.textContent).toContain('Hogar Finanzas');
    expect(element.querySelector('[data-testid="invitation-team"]')?.textContent).toContain(
      'Hogar Finanzas',
    );
    expect(element.querySelector('[data-testid="invitation-inviter"]')?.textContent).toContain(
      'Ana Admin',
    );
    expect(element.querySelector('[data-testid="invitation-email"]')?.textContent).toContain(
      'i***@example.com',
    );
    expect(element.querySelector('[data-testid="invitation-status"]')?.textContent).toContain(
      'PENDIENTE',
    );

    const button = element.querySelector<HTMLButtonElement>('[data-testid="google-login"]');
    expect(button?.textContent).toContain('Continuar con Google');
    button?.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(rememberReturnUrl).toHaveBeenCalledWith(`/invitar/${TOKEN}`);
    expect(signInWithGoogle).toHaveBeenCalledOnce();
  });

  it('muestra el estado no encontrado ante 404 o token inválido', async () => {
    publicInvitation.mockReturnValue(
      throwError(
        () =>
          new ApiError({
            kind: 'http',
            status: 404,
            title: 'No encontrado',
            detail: 'La invitación no existe o el enlace no es válido.',
            code: 'invitacion_no_encontrada',
          }),
      ),
    );
    const { element } = await render();

    expect(element.querySelector('[data-testid="invitation-not-found"]')?.textContent).toContain(
      'no es válido',
    );
    expect(element.querySelector('[data-testid="google-login"]')).toBeNull();

    publicInvitation.mockClear();
    paramMap.next(convertToParamMap({ token: 'corto' }));
    await Promise.resolve();
    expect(publicInvitation).not.toHaveBeenCalled();
  });

  it('muestra el estado de la invitación cuando la API responde 410', async () => {
    publicInvitation.mockReturnValue(
      throwError(
        () =>
          new ApiError({
            kind: 'http',
            status: 410,
            title: 'Invitación no disponible',
            detail: 'La invitación está en estado EXPIRADA y ya no está disponible.',
            code: 'invitacion_expirada',
          }),
      ),
    );
    const { element } = await render();

    expect(element.querySelector('[data-testid="invitation-gone-title"]')?.textContent).toContain(
      'Invitación expirada',
    );
    expect(element.querySelector('[data-testid="invitation-gone-status"]')?.textContent).toContain(
      'EXPIRADA',
    );
    expect(element.querySelector('[data-testid="google-login"]')).toBeNull();
  });

  it('muestra el resumen sin botón de Google cuando ya hay sesión', async () => {
    isAuthenticated.set(true);
    publicInvitation.mockReturnValue(of(summary));
    const { element } = await render();

    expect(
      element.querySelector('[data-testid="invitation-authenticated"]')?.textContent,
    ).toContain('sesión está activa');
    expect(element.querySelector('[data-testid="google-login"]')).toBeNull();
  });
});
