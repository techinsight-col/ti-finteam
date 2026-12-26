import { Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { ApiClient } from '@finteam/http-client';
import { of } from 'rxjs';
import { App } from './app';
import { routes } from './app.routes';
import { REMOTE_COMPONENT_LOADER, type RemoteComponentLoader } from './remote-loader';
import { sections } from './sections';

@Component({
  selector: 'app-test-remote',
  template: '<p data-testid="fake-remote">Contenido del remoto de prueba</p>',
})
class TestRemoteComponent {}

describe('App', () => {
  let fixture: ComponentFixture<App>;
  let router: Router;
  let remoteLoader: { load: ReturnType<typeof vi.fn<RemoteComponentLoader['load']>> };

  beforeEach(async () => {
    remoteLoader = {
      load: vi.fn<RemoteComponentLoader['load']>(async () => TestRemoteComponent),
    };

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
});
