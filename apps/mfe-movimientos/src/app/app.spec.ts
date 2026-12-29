import { TestBed } from '@angular/core/testing';
import { ActiveTeamService, ApiClient } from '@finteam/http-client';
import { of } from 'rxjs';
import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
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
      ],
    }).compileComponents();
  });

  it('should create the movimientos remote', () => {
    const fixture = TestBed.createComponent(App);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('should render the empty movements state and shared API status', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('[data-testid="remote-movimientos"]')).toBeTruthy();
    expect(compiled.querySelector('h2')?.textContent).toContain('Movimientos del equipo');
    expect(compiled.querySelector('[data-testid="remote-movimientos-api"]')?.textContent).toContain(
      'API compartida: operativa (dev v0.1.0)',
    );
  });

  it('muestra y actualiza el equipo activo compartido sin recargar', () => {
    const fixture = TestBed.createComponent(App);
    const compiled = fixture.nativeElement as HTMLElement;
    const activeTeam = TestBed.inject(ActiveTeamService);

    activeTeam.setActiveTeam({
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Hogar',
      status: 'ACTIVO',
      role: 'ADMIN',
    });
    fixture.detectChanges();
    expect(
      compiled.querySelector('[data-testid="remote-movimientos-team"]')?.textContent,
    ).toContain('Equipo activo: Hogar');

    activeTeam.setActiveTeam({
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Pareja',
      status: 'ACTIVO',
      role: 'INTEGRANTE',
    });
    fixture.detectChanges();
    expect(
      compiled.querySelector('[data-testid="remote-movimientos-team"]')?.textContent,
    ).toContain('Equipo activo: Pareja');
  });
});
