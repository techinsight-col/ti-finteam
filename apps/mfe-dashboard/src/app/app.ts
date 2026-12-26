import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-dashboard-remote',
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly summary = [
    { label: 'Ingresos', value: '$ 0,00' },
    { label: 'Gastos', value: '$ 0,00' },
    { label: 'Saldo', value: '$ 0,00' },
  ] as const;
}
