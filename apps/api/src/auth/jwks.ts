export const DEFAULT_JWKS_TTL_MS = 5 * 60_000;
export const DEFAULT_UNKNOWN_KID_COOLDOWN_MS = 30_000;

export interface JwksStoreOptions {
  readonly fetchFn?: typeof fetch;
  readonly now?: () => number;
  readonly ttlMs?: number;
  readonly unknownKidCooldownMs?: number;
}

interface JwksCache {
  readonly keys: Map<string, CryptoKey>;
  readonly fetchedAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Importa únicamente claves asimétricas ES256 (EC / P-256) con `kid`.
 * Cualquier clave simétrica (`kty: oct`), RSA u otro algoritmo se ignora.
 */
export async function importJwksKeys(payload: unknown): Promise<Map<string, CryptoKey>> {
  const keys = new Map<string, CryptoKey>();
  if (!isRecord(payload) || !Array.isArray(payload['keys'])) {
    return keys;
  }

  for (const entry of payload['keys']) {
    if (!isRecord(entry)) {
      continue;
    }
    if (entry['kty'] !== 'EC' || entry['crv'] !== 'P-256' || entry['alg'] !== 'ES256') {
      continue;
    }

    const kid = typeof entry['kid'] === 'string' ? entry['kid'].trim() : '';
    const x = entry['x'];
    const y = entry['y'];
    if (!kid || typeof x !== 'string' || typeof y !== 'string') {
      continue;
    }

    try {
      const key = await crypto.subtle.importKey(
        'jwk',
        { kty: 'EC', crv: 'P-256', x, y, ext: true },
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify'],
      );
      keys.set(kid, key);
    } catch {
      // Una clave malformada no invalida el resto del JWKS.
    }
  }

  return keys;
}

export class JwksUnavailableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'JwksUnavailableError';
  }
}

/**
 * Caché de claves públicas por aislado (ADR-018):
 * - descarga el JWKS una vez y lo reutiliza hasta que vence el TTL;
 * - si llega un `kid` desconocido recarga una sola vez, con enfriamiento para
 *   evitar que un atacante fuerce descargas ilimitadas;
 * - comparte una única descarga concurrente entre peticiones simultáneas.
 */
export class JwksStore {
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;
  private readonly ttlMs: number;
  private readonly unknownKidCooldownMs: number;
  private cache: JwksCache | null = null;
  private refreshPromise: Promise<void> | null = null;
  private lastUnknownKidRefreshAt: number | null = null;

  constructor(
    private readonly url: string,
    options: JwksStoreOptions = {},
  ) {
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.now = options.now ?? (() => Date.now());
    this.ttlMs = options.ttlMs ?? DEFAULT_JWKS_TTL_MS;
    this.unknownKidCooldownMs = options.unknownKidCooldownMs ?? DEFAULT_UNKNOWN_KID_COOLDOWN_MS;
  }

  async getKey(kid: string): Promise<CryptoKey | null> {
    const now = this.now();

    if (this.cache !== null && now - this.cache.fetchedAt < this.ttlMs) {
      const cached = this.cache.keys.get(kid);
      if (cached) {
        return cached;
      }

      // Otra petición ya está recargando el JWKS: comparte esa descarga en vez
      // de rechazar el token mientras la clave nueva está en camino.
      if (this.refreshPromise !== null) {
        try {
          await this.refreshPromise;
        } catch {
          return null;
        }
        return this.cache?.keys.get(kid) ?? null;
      }

      if (
        this.lastUnknownKidRefreshAt !== null &&
        now - this.lastUnknownKidRefreshAt < this.unknownKidCooldownMs
      ) {
        return null;
      }

      this.lastUnknownKidRefreshAt = now;
      try {
        await this.refresh();
      } catch {
        return null;
      }
      return this.cache?.keys.get(kid) ?? null;
    }

    await this.refresh();
    return this.cache?.keys.get(kid) ?? null;
  }

  private async refresh(): Promise<void> {
    if (this.refreshPromise !== null) {
      return this.refreshPromise;
    }

    const request = (async (): Promise<void> => {
      let response: Response;
      try {
        response = await this.fetchFn(this.url, {
          headers: { accept: 'application/json' },
        });
      } catch (error) {
        throw new JwksUnavailableError('No se pudo conectar para obtener el JWKS.', {
          cause: error,
        });
      }

      if (!response.ok) {
        throw new JwksUnavailableError(`El JWKS respondió HTTP ${response.status}.`);
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch (error) {
        throw new JwksUnavailableError('La respuesta del JWKS no es JSON válido.', {
          cause: error,
        });
      }

      const keys = await importJwksKeys(payload);
      this.cache = { keys, fetchedAt: this.now() };
    })();

    this.refreshPromise = request;
    try {
      await request;
    } finally {
      if (this.refreshPromise === request) {
        this.refreshPromise = null;
      }
    }
  }
}
