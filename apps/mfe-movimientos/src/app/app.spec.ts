import { TestBed } from '@angular/core/testing';
import { ApiClient } from '@finteam/http-client';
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
});
