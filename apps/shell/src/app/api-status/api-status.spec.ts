import { TestBed } from '@angular/core/testing';
import type { HealthResponse } from '@finteam/contracts';
import { ApiClient, ApiError } from '@finteam/http-client';
import { of, throwError, type Observable } from 'rxjs';
import { ApiStatus } from './api-status';

const health: HealthResponse = {
  status: 'ok',
  version: '0.1.0',
  env: 'dev',
  time: '2026-12-26T12:00:00.000Z',
};

describe('ApiStatus', () => {
  let healthSpy: ReturnType<typeof vi.fn<() => Observable<HealthResponse>>>;

  beforeEach(async () => {
    healthSpy = vi.fn<() => Observable<HealthResponse>>();
    await TestBed.configureTestingModule({
      imports: [ApiStatus],
      providers: [{ provide: ApiClient, useValue: { health: healthSpy } }],
    }).compileComponents();
  });

  it('muestra el estado operativo con versión y entorno', async () => {
    healthSpy.mockReturnValue(of(health));

    const fixture = TestBed.createComponent(ApiStatus);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    const status = element.querySelector('[data-testid="api-status"]');
    expect(status?.getAttribute('data-state')).toBe('ok');
    expect(status?.textContent).toContain('API operativa · v0.1.0 · dev');
  });

  it('muestra un mensaje claro ante error y permite reintentar', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    healthSpy
      .mockReturnValueOnce(
        throwError(
          () =>
            new ApiError({
              kind: 'network',
              status: 0,
              title: 'Sin conexión con la API',
              detail: 'No se pudo conectar con la API. Comprueba tu conexión e inténtalo de nuevo.',
            }),
        ),
      )
      .mockReturnValueOnce(of(health));

    const fixture = TestBed.createComponent(ApiStatus);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    const status = element.querySelector('[data-testid="api-status"]');
    expect(status?.getAttribute('data-state')).toBe('error');
    expect(status?.textContent).toContain(
      'API no disponible: No se pudo conectar con la API. Comprueba tu conexión e inténtalo de nuevo.',
    );

    element.querySelector<HTMLButtonElement>('[data-testid="api-retry"]')?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(healthSpy).toHaveBeenCalledTimes(2);
    expect(element.querySelector('[data-testid="api-status"]')?.getAttribute('data-state')).toBe(
      'ok',
    );
    consoleError.mockRestore();
  });
});
