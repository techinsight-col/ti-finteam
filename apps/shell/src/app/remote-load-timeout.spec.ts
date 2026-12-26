import { REMOTE_LOAD_TIMEOUT_MS, withTimeout } from './remote-load-timeout';

describe('withTimeout', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('resuelve cuando la promesa termina antes del límite', async () => {
    await expect(withTimeout(Promise.resolve('ok'), 1000)).resolves.toBe('ok');
  });

  it('rechaza cuando se supera el tiempo máximo de espera', async () => {
    vi.useFakeTimers();
    const pending = withTimeout(new Promise<string>(() => {}), REMOTE_LOAD_TIMEOUT_MS);
    const expectation = expect(pending).rejects.toThrow('Tiempo de espera agotado');

    await vi.advanceTimersByTimeAsync(REMOTE_LOAD_TIMEOUT_MS);
    await expectation;
  });
});
