export const REMOTE_LOAD_TIMEOUT_MS = 10_000;

export class RemoteLoadTimeoutError extends Error {
  constructor() {
    super('Tiempo de espera agotado al cargar el remoto.');
    this.name = 'RemoteLoadTimeoutError';
  }
}

export async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new RemoteLoadTimeoutError()), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
