import { NgComponentOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  type OnInit,
  inject,
  input,
  signal,
} from '@angular/core';
import type { Type } from '@angular/core';
import type { RemoteName } from '../../remote-config';
import { REMOTE_LOAD_TIMEOUT_MS, withTimeout } from '../../remote-load-timeout';
import { REMOTE_COMPONENT_LOADER } from '../../remote-loader';

type LoadState = 'loading' | 'ready' | 'error';

@Component({
  selector: 'app-remote-page',
  imports: [NgComponentOutlet],
  templateUrl: './remote-page.html',
  styleUrl: './remote-page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RemotePage implements OnInit {
  readonly heading = input.required<string>();
  readonly description = input('');
  readonly remote = input.required<RemoteName>();

  private readonly loader = inject(REMOTE_COMPONENT_LOADER);
  private loadAttempt = 0;

  protected readonly state = signal<LoadState>('loading');
  protected readonly remoteComponent = signal<Type<unknown> | null>(null);

  ngOnInit(): void {
    void this.loadRemote();
  }

  protected retry(): void {
    void this.loadRemote();
  }

  private async loadRemote(): Promise<void> {
    const attempt = ++this.loadAttempt;
    this.state.set('loading');

    try {
      const component = await withTimeout(this.loader.load(this.remote()), REMOTE_LOAD_TIMEOUT_MS);
      if (attempt !== this.loadAttempt) {
        return;
      }

      this.remoteComponent.set(component);
      this.state.set('ready');
    } catch (error) {
      if (attempt !== this.loadAttempt) {
        return;
      }

      console.error(`No se pudo cargar el remoto '${this.remote()}'.`, error);
      this.state.set('error');
    }
  }
}
