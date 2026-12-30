export const remoteNames = ['mfe-dashboard', 'mfe-movimientos', 'mfe-equipo'] as const;

export type RemoteName = (typeof remoteNames)[number];

export type RemoteUrls = Record<RemoteName, string>;

export interface RuntimeConfig {
  readonly apiBaseUrl: string;
  readonly supabaseUrl: string;
  readonly supabaseAnonKey: string;
  readonly remoteUrls: RemoteUrls;
}

const ENV_KEYS: Record<RemoteName, string> = {
  'mfe-dashboard': 'FT_REMOTE_DASHBOARD_URL',
  'mfe-movimientos': 'FT_REMOTE_MOVIMIENTOS_URL',
  'mfe-equipo': 'FT_REMOTE_EQUIPO_URL',
};

export const DEFAULT_API_BASE_URL = 'http://127.0.0.1:8787/api/v1';
export const DEFAULT_SUPABASE_URL = 'http://127.0.0.1:54321';

const DEFAULT_URLS: RemoteUrls = {
  'mfe-dashboard': 'http://127.0.0.1:4201',
  'mfe-movimientos': 'http://127.0.0.1:4202',
  'mfe-equipo': 'http://127.0.0.1:4203',
};

function normalizeUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

function defaultRuntimeConfig(): RuntimeConfig {
  return {
    apiBaseUrl: DEFAULT_API_BASE_URL,
    supabaseUrl: DEFAULT_SUPABASE_URL,
    supabaseAnonKey: '',
    remoteUrls: { ...DEFAULT_URLS },
  };
}

export function parseRemoteUrls(raw: unknown): RemoteUrls {
  const urls: RemoteUrls = { ...DEFAULT_URLS };

  if (!raw || typeof raw !== 'object') {
    return urls;
  }

  const config = raw as Record<string, unknown>;
  for (const remoteName of remoteNames) {
    const value = config[ENV_KEYS[remoteName]];
    if (typeof value === 'string' && value.trim().length > 0) {
      urls[remoteName] = normalizeUrl(value);
    }
  }

  return urls;
}

export function parseRuntimeConfig(raw: unknown): RuntimeConfig {
  if (!raw || typeof raw !== 'object') {
    return defaultRuntimeConfig();
  }

  const config = raw as Record<string, unknown>;
  const configuredApiBaseUrl = config['FT_API_BASE_URL'];
  const apiBaseUrl =
    typeof configuredApiBaseUrl === 'string' && configuredApiBaseUrl.trim().length > 0
      ? normalizeUrl(configuredApiBaseUrl)
      : DEFAULT_API_BASE_URL;
  const configuredSupabaseUrl = config['FT_SUPABASE_URL'];
  const supabaseUrl =
    typeof configuredSupabaseUrl === 'string' && configuredSupabaseUrl.trim().length > 0
      ? normalizeUrl(configuredSupabaseUrl)
      : DEFAULT_SUPABASE_URL;
  const configuredSupabaseAnonKey = config['FT_SUPABASE_ANON_KEY'];
  const supabaseAnonKey =
    typeof configuredSupabaseAnonKey === 'string' ? configuredSupabaseAnonKey.trim() : '';

  return {
    apiBaseUrl,
    supabaseUrl,
    supabaseAnonKey,
    remoteUrls: parseRemoteUrls(raw),
  };
}

let runtimeConfigPromise: Promise<RuntimeConfig> | undefined;
let runtimeConfigSnapshot: RuntimeConfig = defaultRuntimeConfig();

/** Devuelve la última configuración cargada, con fallback local. */
export function getRuntimeConfig(): RuntimeConfig {
  return runtimeConfigSnapshot;
}

/** Carga `config.json` una sola vez y cachea el resultado. */
export function loadRuntimeConfig(): Promise<RuntimeConfig> {
  if (!runtimeConfigPromise) {
    runtimeConfigPromise = (async () => {
      try {
        const configUrl = new URL('config.json', document.baseURI);
        const response = await fetch(configUrl, { cache: 'no-store' });
        if (!response.ok) {
          return defaultRuntimeConfig();
        }
        return parseRuntimeConfig(await response.json());
      } catch {
        return defaultRuntimeConfig();
      }
    })().then((config) => {
      runtimeConfigSnapshot = config;
      return config;
    });
  }

  return runtimeConfigPromise;
}

export async function loadRemoteUrls(): Promise<RemoteUrls> {
  return (await loadRuntimeConfig()).remoteUrls;
}
