import { InjectionToken, Injectable } from '@angular/core';
import type { Type } from '@angular/core';
import { loadRemoteComponent } from './federation';
import { loadRemoteUrls, type RemoteName, type RemoteUrls } from './remote-config';

export interface RemoteComponentLoader {
  load(remoteName: RemoteName): Promise<Type<unknown>>;
}

export const REMOTE_COMPONENT_LOADER = new InjectionToken<RemoteComponentLoader>(
  'REMOTE_COMPONENT_LOADER',
);

@Injectable({ providedIn: 'root' })
export class FederationRemoteComponentLoader implements RemoteComponentLoader {
  private urlsPromise: Promise<RemoteUrls> | undefined;

  async load(remoteName: RemoteName): Promise<Type<unknown>> {
    this.urlsPromise ??= loadRemoteUrls();
    const urls = await this.urlsPromise;

    return loadRemoteComponent(urls[remoteName], remoteName);
  }
}
