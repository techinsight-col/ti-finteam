import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ApiError } from '@finteam/http-client';
import { TeamsService } from '../../teams/teams.service';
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
});
