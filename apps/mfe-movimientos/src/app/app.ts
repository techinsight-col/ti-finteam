import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-movimientos-remote',
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {}
