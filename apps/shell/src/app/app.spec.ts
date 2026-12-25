import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { sections } from './sections';

describe('App', () => {
  let fixture: ComponentFixture<App>;
  let router: Router;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes, withComponentInputBinding())],
    }).compileComponents();

    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(App);
  });

  async function navigate(url: string): Promise<HTMLElement> {
    await router.navigateByUrl(url);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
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

  it('muestra la página 404 y enlaza al inicio para rutas desconocidas', async () => {
    const element = await navigate('/ruta-inexistente');

    expect(element.querySelector('h1')?.textContent).toContain('Página no encontrada');
    const homeLink = element.querySelector<HTMLAnchorElement>('.not-found__link');
    expect(homeLink?.getAttribute('href')).toBe('/');
    expect(homeLink?.textContent).toContain('Volver al inicio');

    homeLink?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(router.url).toBe('/dashboard');
  });

  it('muestra y cierra el aviso del botón agregar movimiento', async () => {
    const element = await navigate('/dashboard');
    const addButton = element.querySelector<HTMLButtonElement>('[data-testid="add-movement"]');

    addButton?.click();
    fixture.detectChanges();
    expect(element.querySelector('[role="status"]')?.textContent).toContain('próximo MVP');

    element.querySelector<HTMLButtonElement>('.app-notice__close')?.click();
    fixture.detectChanges();
    expect(element.querySelector('[role="status"]')).toBeNull();
  });
});
