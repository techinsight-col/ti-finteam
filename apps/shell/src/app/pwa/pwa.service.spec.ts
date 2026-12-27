import { TestBed } from '@angular/core/testing';
import { PWA_ENABLED, PWA_RELOAD, PwaService } from './pwa.service';

class FakeWorker extends EventTarget {
  state: ServiceWorkerState = 'installing';
  readonly postMessage = vi.fn();
}

class FakeRegistration extends EventTarget {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  active: FakeWorker | null = null;
  readonly update = vi.fn(async () => undefined);
}

class FakeContainer extends EventTarget {
  controller: FakeWorker | null = null;
  readonly registration = new FakeRegistration();
  readonly register = vi.fn(async () => this.registration as unknown as ServiceWorkerRegistration);
}

describe('PwaService', () => {
  let container: FakeContainer;
  let reload: ReturnType<typeof vi.fn>;
  let originalServiceWorker: PropertyDescriptor | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    container = new FakeContainer();
    reload = vi.fn();
    originalServiceWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: container as unknown as ServiceWorkerContainer,
    });
  });

  afterEach(() => {
    if (originalServiceWorker) {
      Object.defineProperty(navigator, 'serviceWorker', originalServiceWorker);
    } else {
      Reflect.deleteProperty(navigator, 'serviceWorker');
    }
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  function createService(enabled = true): PwaService {
    TestBed.configureTestingModule({
      providers: [
        { provide: PWA_ENABLED, useValue: enabled },
        { provide: PWA_RELOAD, useValue: reload },
      ],
    });
    return TestBed.inject(PwaService);
  }

  it('registra el service worker en producción sin ocultar el caché HTTP', async () => {
    const service = createService();

    await service.initialize();

    expect(container.register).toHaveBeenCalledWith('sw.js', { updateViaCache: 'none' });
    expect(container.register).toHaveBeenCalledTimes(1);

    await service.initialize();
    expect(container.register).toHaveBeenCalledTimes(1);
  });

  it('no registra el service worker si la PWA está deshabilitada', async () => {
    const service = createService(false);

    await service.initialize();

    expect(container.register).not.toHaveBeenCalled();
  });

  it('avisa cuando una nueva versión queda instalada y esperando', async () => {
    container.controller = new FakeWorker();
    const service = createService();
    await service.initialize();

    const installing = new FakeWorker();
    container.registration.installing = installing;
    container.registration.dispatchEvent(new Event('updatefound'));
    installing.state = 'installed';
    installing.dispatchEvent(new Event('statechange'));

    expect(service.updateAvailable()).toBe(true);
  });

  it('no avisa de actualización en la primera instalación sin controlador previo', async () => {
    const service = createService();
    await service.initialize();

    const installing = new FakeWorker();
    container.registration.installing = installing;
    container.registration.dispatchEvent(new Event('updatefound'));
    installing.state = 'installed';
    installing.dispatchEvent(new Event('statechange'));

    expect(service.updateAvailable()).toBe(false);
  });

  it('detecta una versión en espera al cargar la aplicación', async () => {
    container.controller = new FakeWorker();
    container.registration.waiting = new FakeWorker();
    const service = createService();

    await service.initialize();

    expect(service.updateAvailable()).toBe(true);
  });

  it('recarga solo después de aceptar la actualización', async () => {
    container.controller = new FakeWorker();
    const waiting = new FakeWorker();
    container.registration.waiting = waiting;
    const service = createService();
    await service.initialize();

    container.dispatchEvent(new Event('controllerchange'));
    expect(reload).not.toHaveBeenCalled();

    service.acceptUpdate();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reload).not.toHaveBeenCalled();

    container.dispatchEvent(new Event('controllerchange'));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(service.updateAvailable()).toBe(false);
  });
});
