import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ApiError } from '@finteam/http-client';
import { TeamsService } from '../../teams/teams.service';
import { extractInvitationToken, invitationPath } from './invitation-link';
import { OnboardingPage } from './onboarding-page';

describe('OnboardingPage', () => {
  let createTeam: ReturnType<typeof vi.fn<(name: string) => Promise<unknown>>>;
  let navigateByUrl: ReturnType<typeof vi.fn<(url: string) => Promise<boolean>>>;

  beforeEach(async () => {
    createTeam = vi.fn<(name: string) => Promise<unknown>>();
    navigateByUrl = vi.fn<(url: string) => Promise<boolean>>(async () => true);
    await TestBed.configureTestingModule({
      imports: [OnboardingPage],
      providers: [
        { provide: TeamsService, useValue: { createTeam } },
        { provide: Router, useValue: { navigateByUrl } },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  async function render() {
    const fixture = TestBed.createComponent(OnboardingPage);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const input = element.querySelector<HTMLInputElement>('[data-testid="team-name"]');
    const form = element.querySelector<HTMLFormElement>('form');
    return { fixture, element, input, form };
  }

  async function submitName(
    input: HTMLInputElement,
    form: HTMLFormElement,
    name: string,
  ): Promise<void> {
    input.value = name;
    input.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await Promise.resolve();
    await Promise.resolve();
  }

  it('muestra el onboarding con la acción Crear equipo', async () => {
    const { element } = await render();

    expect(element.querySelector('h1')?.textContent).toContain('Crea tu primer equipo');
    expect(element.querySelector('[data-testid="create-team-submit"]')?.textContent).toContain(
      'Crear equipo',
    );
  });

  it('valida localmente el nombre antes de llamar a la API', async () => {
    const { fixture, element, input, form } = await render();
    if (!input || !form) throw new Error('Formulario no renderizado');

    await submitName(input, form, '  ab  ');
    fixture.detectChanges();

    expect(createTeam).not.toHaveBeenCalled();
    expect(element.querySelector('[data-testid="create-team-error"]')?.textContent).toContain(
      'entre 3 y 60 caracteres',
    );
  });

  it('crea el equipo con el nombre recortado y navega al dashboard', async () => {
    createTeam.mockResolvedValue({ id: 'team-1', name: 'Hogar' });
    const { fixture, input, form } = await render();
    if (!input || !form) throw new Error('Formulario no renderizado');

    await submitName(input, form, '  Hogar  ');
    fixture.detectChanges();

    expect(createTeam).toHaveBeenCalledWith('Hogar');
    expect(navigateByUrl).toHaveBeenCalledWith('/dashboard');
  });

  it('muestra el mensaje de límite cuando la API responde 409 limite_equipos', async () => {
    createTeam.mockRejectedValue(
      new ApiError({
        kind: 'http',
        status: 409,
        title: 'Límite de equipos alcanzado',
        detail: 'Ya alcanzaste el máximo de 5 equipos activos.',
        code: 'limite_equipos',
      }),
    );
    const { fixture, element, input, form } = await render();
    if (!input || !form) throw new Error('Formulario no renderizado');

    await submitName(input, form, 'Hogar');
    fixture.detectChanges();

    expect(element.querySelector('[data-testid="create-team-error"]')?.textContent).toContain(
      'máximo de 5 equipos activos',
    );
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('muestra el error de validación del campo name devuelto por la API', async () => {
    createTeam.mockRejectedValue(
      new ApiError({
        kind: 'http',
        status: 400,
        title: 'Solicitud inválida',
        detail: 'El nombre del equipo debe tener entre 3 y 60 caracteres.',
        code: 'nombre_invalido',
        errors: [{ path: 'name', message: 'Nombre inválido desde la API.' }],
      }),
    );
    const { fixture, element, input, form } = await render();
    if (!input || !form) throw new Error('Formulario no renderizado');

    await submitName(input, form, 'Hogar');
    fixture.detectChanges();

    expect(element.querySelector('[data-testid="create-team-error"]')?.textContent).toContain(
      'Nombre inválido desde la API.',
    );
  });

  it('muestra la opción de pegar un enlace de invitación', async () => {
    const { element } = await render();

    expect(element.querySelector('[data-testid="invite-link-input"]')).toBeTruthy();
    expect(element.querySelector('[data-testid="invite-link-submit"]')?.textContent).toContain(
      'Ir a la invitación',
    );
  });

  it('muestra un error y no navega si el enlace de invitación no es válido', async () => {
    const { fixture, element } = await render();
    const input = element.querySelector<HTMLInputElement>('[data-testid="invite-link-input"]');
    const form = input?.closest('form');
    if (!input || !form) throw new Error('Formulario de invitación no renderizado');

    input.value = 'https://app.finteam.test/otra-ruta';
    input.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();

    expect(element.querySelector('[data-testid="invite-link-error"]')?.textContent).toContain(
      'enlace de invitación válido',
    );
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('navega a /invitar/:token con el token extraído del enlace pegado', async () => {
    const { fixture, element } = await render();
    const input = element.querySelector<HTMLInputElement>('[data-testid="invite-link-input"]');
    const form = input?.closest('form');
    if (!input || !form) throw new Error('Formulario de invitación no renderizado');

    input.value = 'https://app.finteam.test/invitar/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd';
    input.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await Promise.resolve();
    fixture.detectChanges();

    expect(navigateByUrl).toHaveBeenCalledWith(
      '/invitar/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd',
    );
  });
});

describe('invitation-link', () => {
  const token = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd';

  it('extrae el token de enlaces absolutos o relativos /invitar/:token', () => {
    expect(extractInvitationToken(`https://app.finteam.test/invitar/${token}`)).toBe(token);
    expect(extractInvitationToken(`/invitar/${token}`)).toBe(token);
    expect(extractInvitationToken(`  https://app.finteam.test/invitar/${token}/  `)).toBe(token);
    expect(invitationPath(token)).toBe(`/invitar/${token}`);
  });

  it('rechaza enlaces vacíos, con otra ruta, protocolo o token inválido', () => {
    expect(extractInvitationToken('')).toBeNull();
    expect(extractInvitationToken('https://app.finteam.test/dashboard')).toBeNull();
    expect(extractInvitationToken(`javascript:alert(1)//invitar/${token}`)).toBeNull();
    expect(extractInvitationToken('https://app.finteam.test/invitar/corto')).toBeNull();
    expect(extractInvitationToken(`https://app.finteam.test/invitar/${token}?x=1#y`)).toBe(token);
  });
});
