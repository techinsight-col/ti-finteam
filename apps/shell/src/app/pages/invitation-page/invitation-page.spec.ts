import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import type { PublicInvitation, Team } from '@finteam/contracts';
import { ApiClient, ApiError } from '@finteam/http-client';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { AuthService } from '../../auth/auth.service';
import { TeamsService } from '../../teams/teams.service';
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
  const acceptInvitation = vi.fn<(token: string) => ReturnType<ApiClient['acceptInvitation']>>();
  const rejectInvitation = vi.fn<(token: string) => ReturnType<ApiClient['rejectInvitation']>>();
  const rememberReturnUrl = vi.fn<(url: string) => void>();
  const signInWithGoogle = vi.fn<() => Promise<boolean>>();
  const signOut = vi.fn<() => Promise<void>>();
  const activateTeam = vi.fn<(team: Team) => void>();
  const isAuthenticated = signal(false);
  const errorMessage = signal<string | null>(null);
  let paramMap: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let navigateByUrl: ReturnType<typeof vi.spyOn>;

  const acceptedTeam: Team = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Hogar Finanzas',
    status: 'ACTIVO',
    role: 'INTEGRANTE',
  };

  beforeEach(() => {
    publicInvitation.mockReset();
    acceptInvitation.mockReset();
    rejectInvitation.mockReset();
    rememberReturnUrl.mockReset();
    signInWithGoogle.mockReset();
    signOut.mockReset().mockResolvedValue(undefined);
    activateTeam.mockReset();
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
        { provide: ApiClient, useValue: { publicInvitation, acceptInvitation, rejectInvitation } },
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: isAuthenticated.asReadonly(),
            errorMessage: errorMessage.asReadonly(),
            rememberReturnUrl,
            signInWithGoogle,
            signOut,
          },
        },
        { provide: TeamsService, useValue: { activateTeam } },
      ],
    });
    navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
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

  it('muestra aceptar y rechazar sin botón de Google cuando ya hay sesión', async () => {
    isAuthenticated.set(true);
    publicInvitation.mockReturnValue(of(summary));
    const { element } = await render();

    expect(
      element.querySelector('[data-testid="invitation-authenticated"]')?.textContent,
    ).toContain('Acepta la invitación');
    expect(element.querySelector('[data-testid="invitation-accept"]')).not.toBeNull();
    expect(element.querySelector('[data-testid="invitation-reject"]')).not.toBeNull();
    expect(element.querySelector('[data-testid="google-login"]')).toBeNull();
  });

  it('acepta la invitación, activa el equipo y navega al dashboard', async () => {
    isAuthenticated.set(true);
    publicInvitation.mockReturnValue(of(summary));
    const pending = new Subject<{ status: 'ACEPTADA'; team: Team }>();
    acceptInvitation.mockReturnValue(pending.asObservable());
    const { fixture, element } = await render();

    const acceptButton = element.querySelector<HTMLButtonElement>(
      '[data-testid="invitation-accept"]',
    );
    const rejectButton = element.querySelector<HTMLButtonElement>(
      '[data-testid="invitation-reject"]',
    );
    acceptButton?.click();
    fixture.detectChanges();

    expect(acceptInvitation).toHaveBeenCalledWith(TOKEN);
    expect(acceptButton?.disabled).toBe(true);
    expect(rejectButton?.disabled).toBe(true);
    expect(acceptButton?.textContent).toContain('Aceptando invitación');

    pending.next({ status: 'ACEPTADA', team: acceptedTeam });
    pending.complete();
    await fixture.whenStable();

    expect(activateTeam).toHaveBeenCalledWith(acceptedTeam);
    expect(navigateByUrl).toHaveBeenCalledWith('/dashboard');
  });

  it('ignora un segundo clic mientras la aceptación está en curso', async () => {
    isAuthenticated.set(true);
    publicInvitation.mockReturnValue(of(summary));
    const pending = new Subject<{ status: 'ACEPTADA'; team: Team }>();
    acceptInvitation.mockReturnValue(pending.asObservable());
    const { element } = await render();

    const acceptButton = element.querySelector<HTMLButtonElement>(
      '[data-testid="invitation-accept"]',
    );
    acceptButton?.click();
    acceptButton?.click();

    expect(acceptInvitation).toHaveBeenCalledOnce();
    pending.next({ status: 'ACEPTADA', team: acceptedTeam });
    pending.complete();
  });

  it('rechaza la invitación y muestra el estado RECHAZADA sin crear equipo activo', async () => {
    isAuthenticated.set(true);
    publicInvitation.mockReturnValue(of(summary));
    rejectInvitation.mockReturnValue(of({ status: 'RECHAZADA' }));
    const { fixture, element } = await render();

    element.querySelector<HTMLButtonElement>('[data-testid="invitation-reject"]')?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(rejectInvitation).toHaveBeenCalledWith(TOKEN);
    expect(activateTeam).not.toHaveBeenCalled();
    expect(navigateByUrl).not.toHaveBeenCalled();
    expect(element.querySelector('[data-testid="invitation-gone-title"]')?.textContent).toContain(
      'Invitación rechazada',
    );
    expect(element.querySelector('[data-testid="invitation-gone-status"]')?.textContent).toContain(
      'RECHAZADA',
    );
  });

  it('muestra el correo esperado enmascarado ante 403 y permite cerrar sesión', async () => {
    isAuthenticated.set(true);
    publicInvitation.mockReturnValue(of(summary));
    acceptInvitation.mockReturnValue(
      throwError(
        () =>
          new ApiError({
            kind: 'http',
            status: 403,
            title: 'Correo no coincide',
            detail: 'La invitación fue enviada a otro correo electrónico.',
            code: 'correo_no_coincide',
            maskedEmail: 'o***@example.com',
          }),
      ),
    );
    const { fixture, element } = await render();

    element.querySelector<HTMLButtonElement>('[data-testid="invitation-accept"]')?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(
      element.querySelector('[data-testid="invitation-mismatch-email"]')?.textContent,
    ).toContain('o***@example.com');
    expect(element.querySelector('[data-testid="invitation-accept"]')).toBeNull();
    expect(element.querySelector('[data-testid="invitation-reject"]')).toBeNull();
    element.querySelector<HTMLButtonElement>('[data-testid="invitation-sign-out"]')?.click();
    await fixture.whenStable();
    expect(signOut).toHaveBeenCalledOnce();
  });

  it('usa el correo enmascarado del resumen si el error 403 no lo incluye', async () => {
    isAuthenticated.set(true);
    publicInvitation.mockReturnValue(of(summary));
    rejectInvitation.mockReturnValue(
      throwError(
        () =>
          new ApiError({
            kind: 'http',
            status: 403,
            title: 'Correo no coincide',
            detail: 'La invitación fue enviada a otro correo electrónico.',
            code: 'correo_no_coincide',
          }),
      ),
    );
    const { fixture, element } = await render();

    element.querySelector<HTMLButtonElement>('[data-testid="invitation-reject"]')?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(
      element.querySelector('[data-testid="invitation-mismatch-email"]')?.textContent,
    ).toContain('i***@example.com');
  });

  it('muestra 410 al aceptar como invitación no disponible con su estado', async () => {
    isAuthenticated.set(true);
    publicInvitation.mockReturnValue(of(summary));
    acceptInvitation.mockReturnValue(
      throwError(
        () =>
          new ApiError({
            kind: 'http',
            status: 410,
            title: 'Invitación no disponible',
            detail: 'La invitación ya fue aceptada.',
            code: 'invitacion_aceptada',
          }),
      ),
    );
    const { fixture, element } = await render();

    element.querySelector<HTMLButtonElement>('[data-testid="invitation-accept"]')?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(element.querySelector('[data-testid="invitation-gone-status"]')?.textContent).toContain(
      'ACEPTADA',
    );
    expect(activateTeam).not.toHaveBeenCalled();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it.each([
    ['equipo_cerrado', 'cerrado y ya no admite integrantes'],
    ['limite_integrantes', 'máximo de 20 integrantes'],
  ])('muestra el mensaje de 409 %s sin salir del resumen', async (code, expected) => {
    isAuthenticated.set(true);
    publicInvitation.mockReturnValue(of(summary));
    acceptInvitation.mockReturnValue(
      throwError(
        () =>
          new ApiError({
            kind: 'http',
            status: 409,
            title: 'Conflicto',
            detail: 'Conflicto',
            code,
          }),
      ),
    );
    const { fixture, element } = await render();

    element.querySelector<HTMLButtonElement>('[data-testid="invitation-accept"]')?.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(element.querySelector('[data-testid="invitation-action-error"]')?.textContent).toContain(
      expected,
    );
    expect(
      element.querySelector<HTMLButtonElement>('[data-testid="invitation-accept"]')?.disabled,
    ).toBe(false);
    expect(activateTeam).not.toHaveBeenCalled();
  });

  it('muestra 403 correo_no_verificado y 404 al responder', async () => {
    isAuthenticated.set(true);
    publicInvitation.mockReturnValue(of(summary));
    acceptInvitation.mockReturnValueOnce(
      throwError(
        () =>
          new ApiError({
            kind: 'http',
            status: 403,
            title: 'Correo no verificado',
            detail: 'Tu correo debe estar verificado para responder a esta invitación.',
            code: 'correo_no_verificado',
          }),
      ),
    );
    const { fixture, element } = await render();

    element.querySelector<HTMLButtonElement>('[data-testid="invitation-accept"]')?.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(element.querySelector('[data-testid="invitation-action-error"]')?.textContent).toContain(
      'verificado',
    );

    rejectInvitation.mockReturnValue(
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
    element.querySelector<HTMLButtonElement>('[data-testid="invitation-reject"]')?.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(element.querySelector('[data-testid="invitation-not-found"]')).not.toBeNull();
  });
});
