import { parseRemoteUrls } from './remote-config';

describe('parseRemoteUrls', () => {
  it('usa las URLs locales por defecto cuando la configuración no es válida', () => {
    expect(parseRemoteUrls(null)).toEqual({
      'mfe-dashboard': 'http://127.0.0.1:4201',
      'mfe-movimientos': 'http://127.0.0.1:4202',
    });
    expect(parseRemoteUrls({ FT_REMOTE_DASHBOARD_URL: 42 })).toEqual({
      'mfe-dashboard': 'http://127.0.0.1:4201',
      'mfe-movimientos': 'http://127.0.0.1:4202',
    });
  });

  it('lee las URLs de entorno y elimina la barra final', () => {
    expect(
      parseRemoteUrls({
        FT_REMOTE_DASHBOARD_URL: ' https://finteam-dashboard-dev.pages.dev/ ',
        FT_REMOTE_MOVIMIENTOS_URL: 'https://finteam-movimientos-dev.pages.dev///',
      }),
    ).toEqual({
      'mfe-dashboard': 'https://finteam-dashboard-dev.pages.dev',
      'mfe-movimientos': 'https://finteam-movimientos-dev.pages.dev',
    });
  });
});
