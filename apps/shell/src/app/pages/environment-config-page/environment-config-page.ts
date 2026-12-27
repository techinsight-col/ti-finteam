import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { getRuntimeConfig } from '../../remote-config';

@Component({
  selector: 'app-environment-config-page',
  templateUrl: './environment-config-page.html',
  styleUrl: './environment-config-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EnvironmentConfigPage {
  readonly heading = input.required<string>();
  readonly description = input('');
  protected readonly config = getRuntimeConfig();
  protected readonly supabaseConfigured = this.config.supabaseAnonKey.length > 0;
}
