export const remoteNames = ['mfe-dashboard', 'mfe-movimientos'] as const;

export type RemoteName = (typeof remoteNames)[number];

export type RemoteUrls = Record<RemoteName, string>;

const ENV_KEYS: Record<RemoteName, string> = {
  'mfe-dashboard': 'FT_REMOTE_DASHBOARD_URL',
  'mfe-movimientos': 'FT_REMOTE_MOVIMIENTOS_URL',
};

const DEFAULT_URLS: RemoteUrls = {
  'mfe-dashboard': 'http://127.0.0.1:4201',
  'mfe-movimientos': 'http://127.0.0.1:4202',
};

function normalizeUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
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

export async function loadRemoteUrls(): Promise<RemoteUrls> {
  try {
    const configUrl = new URL('config.json', document.baseURI);
    const response = await fetch(configUrl, { cache: 'no-store' });
    if (!response.ok) {
      return { ...DEFAULT_URLS };
    }
    return parseRemoteUrls(await response.json());
  } catch {
    return { ...DEFAULT_URLS };
  }
}
