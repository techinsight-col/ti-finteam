import { TestBed } from '@angular/core/testing';
import { EnvironmentConfigPage } from './environment-config-page';

describe('EnvironmentConfigPage', () => {
  it('muestra las URLs de runtime y el estado de la clave pública de Supabase', async () => {
    await TestBed.configureTestingModule({
      imports: [EnvironmentConfigPage],
    }).compileComponents();

    const fixture = TestBed.createComponent(EnvironmentConfigPage);
    fixture.componentRef.setInput('heading', 'Configuración');
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('http://127.0.0.1:8787/api/v1');
    expect(element.textContent).toContain('http://127.0.0.1:54321');
    expect(element.textContent).toContain('http://127.0.0.1:4201');
    expect(element.textContent).toContain('http://127.0.0.1:4202');
    expect(element.textContent).toContain('http://127.0.0.1:4203');
    expect(element.textContent).toContain('Clave pública sin configurar');
  });
});
