import type { Type } from '@angular/core';
import { initFederation, type NativeFederationResult } from '@angular-architects/native-federation';
import type { RemoteName } from './remote-config';

let federationPromise: Promise<NativeFederationResult> | undefined;

interface RemoteComponentModule {
  readonly default?: Type<unknown>;
  readonly App?: Type<unknown>;
}

export function initializeFederation(): Promise<NativeFederationResult> {
  if (!federationPromise) {
    federationPromise = initFederation(
      {},
      {
        cacheTag: Date.now().toString(),
      },
    ).catch((error: unknown) => {
      federationPromise = undefined;
      throw error;
    });
  }

  return federationPromise;
}

export async function loadRemoteComponent(
  remoteBaseUrl: string,
  remoteName: RemoteName,
): Promise<Type<unknown>> {
  const federation = await initializeFederation();
  const remoteEntryUrl = `${remoteBaseUrl.replace(/\/+$/, '')}/remoteEntry.json`;

  await federation.initRemoteEntry(remoteEntryUrl, remoteName);

  const module = await federation.loadRemoteModule<RemoteComponentModule>(
    remoteName,
    './Component',
  );
  const component = module.default ?? module.App;

  if (!component) {
    throw new Error(`El remoto '${remoteName}' no expone un componente válido.`);
  }

  return component;
}
