import {
  DEFAULT_API_BASE_URL,
  DEFAULT_SUPABASE_URL,
  parseRemoteUrls,
  parseRuntimeConfig,
} from './remote-config';

describe('parseRemoteUrls', () => {
  it('usa las URLs locales por defecto cuando la configuración no es válida', () => {
    expect(parseRemoteUrls(null)).toEqual({
      'mfe-dashboard': 'http://127.0.0.1:4201',
      'mfe-movimientos': 'http://127.0.0.1:4202',
      'mfe-equipo': 'http://127.0.0.1:4203',
    });
    expect(parseRemoteUrls({ FT_REMOTE_DASHBOARD_URL: 42 })).toEqual({
      'mfe-dashboard': 'http://127.0.0.1:4201',
      'mfe-movimientos': 'http://127.0.0.1:4202',
      'mfe-equipo': 'http://127.0.0.1:4203',
    });
  });

  it('lee las URLs de entorno y elimina la barra final', () => {
    expect(
      parseRemoteUrls({
        FT_REMOTE_DASHBOARD_URL: ' https://finteam-dashboard-dev.pages.dev/ ',
        FT_REMOTE_MOVIMIENTOS_URL: 'https://finteam-movimientos-dev.pages.dev///',
        FT_REMOTE_EQUIPO_URL: ' https://finteam-equipo-dev.pages.dev/ ',
      }),
    ).toEqual({
      'mfe-dashboard': 'https://finteam-dashboard-dev.pages.dev',
      'mfe-movimientos': 'https://finteam-movimientos-dev.pages.dev',
      'mfe-equipo': 'https://finteam-equipo-dev.pages.dev',
    });
  });
});

describe('parseRuntimeConfig', () => {
  it('lee la URL de la API y los remotos, y elimina barras finales', () => {
    expect(
      parseRuntimeConfig({
        FT_API_BASE_URL: ' https://finteam-api-dev.example.workers.dev/api/v1/ ',
        FT_REMOTE_DASHBOARD_URL: 'https://finteam-dashboard-dev.pages.dev/',
        FT_REMOTE_MOVIMIENTOS_URL: 'https://finteam-movimientos-dev.pages.dev',
        FT_REMOTE_EQUIPO_URL: 'https://finteam-equipo-dev.pages.dev/',
        FT_SUPABASE_URL: ' https://finteam-dev.supabase.co/ ',
        FT_SUPABASE_ANON_KEY: ' anon-key ',
      }),
    ).toEqual({
      apiBaseUrl: 'https://finteam-api-dev.example.workers.dev/api/v1',
      supabaseUrl: 'https://finteam-dev.supabase.co',
      supabaseAnonKey: 'anon-key',
      remoteUrls: {
        'mfe-dashboard': 'https://finteam-dashboard-dev.pages.dev',
        'mfe-movimientos': 'https://finteam-movimientos-dev.pages.dev',
        'mfe-equipo': 'https://finteam-equipo-dev.pages.dev',
      },
    });
  });

  it('usa los valores locales por defecto cuando faltan datos', () => {
    expect(parseRuntimeConfig({})).toEqual({
      apiBaseUrl: DEFAULT_API_BASE_URL,
      supabaseUrl: DEFAULT_SUPABASE_URL,
      supabaseAnonKey: '',
      remoteUrls: {
        'mfe-dashboard': 'http://127.0.0.1:4201',
        'mfe-movimientos': 'http://127.0.0.1:4202',
        'mfe-equipo': 'http://127.0.0.1:4203',
      },
    });
    expect(parseRuntimeConfig(null).apiBaseUrl).toBe(DEFAULT_API_BASE_URL);
    expect(parseRuntimeConfig(null).supabaseUrl).toBe(DEFAULT_SUPABASE_URL);
  });
});
