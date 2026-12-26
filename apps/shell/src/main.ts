import { initializeFederation } from './app/federation';
import { loadRuntimeConfig } from './app/remote-config';

Promise.all([
  initializeFederation().catch((err: unknown) => console.error(err)),
  loadRuntimeConfig(),
])
  .then(() => import('./bootstrap'))
  .catch((err: unknown) => console.error(err));
