import { z, type ZodType } from 'zod';

/** Máximo de llamadas a Supabase permitidas por petición (US-1.5). */
export const MAX_SUBREQUESTS_PER_REQUEST = 3;

export interface SelectQuery {
  readonly columns: string;
  readonly filters?: Readonly<Record<string, string>>;
  readonly limit?: number;
}

/**
 * Cliente de datos mínimo sobre la API REST (PostgREST) de Supabase.
 *
 * Se crea uno por petición autenticada y lleva el JWT del usuario en
 * `Authorization`, de modo que RLS se evalúa con ese usuario. El presupuesto
 * de subrequests evita superar el límite del plan gratuito.
 */
export interface DataClient {
  select<T>(table: string, query: SelectQuery, schema: ZodType<T>): Promise<T[]>;
  rpc<T>(fn: string, args: Readonly<Record<string, unknown>>, schema: ZodType<T>): Promise<T>;
}

export interface PostgrestClientOptions {
  readonly supabaseUrl: string;
  readonly apiKey: string;
  /** JWT del usuario o de service role; se omite en llamadas públicas con `anon`. */
  readonly bearerToken?: string;
  readonly fetchFn?: typeof fetch;
  readonly maxRequests?: number;
}

export class DataUnavailableError extends Error {
  constructor() {
    super('No se pudo contactar con el servicio de datos.');
    this.name = 'DataUnavailableError';
  }
}

export class DataRequestError extends Error {
  readonly status: number;
  /** Código de dominio devuelto por PostgREST (por ejemplo `limite_equipos`). */
  readonly reason: string | undefined;
  /** Detalle acotado devuelto por PostgREST (por ejemplo el correo enmascarado). */
  readonly details: string | undefined;

  constructor(status: number, reason?: string, details?: string) {
    super(`El servicio de datos respondió con estado ${status}.`);
    this.name = 'DataRequestError';
    this.status = status;
    this.reason = reason;
    this.details = details;
  }
}

const SAFE_ERROR_REASON = /^[a-z][a-z0-9_]{0,63}$/;

interface PostgrestErrorInfo {
  readonly reason?: string;
  readonly details?: string;
}

async function extractErrorInfo(response: Response): Promise<PostgrestErrorInfo> {
  try {
    const payload: unknown = await response.json();
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      return {};
    }
    const record = payload as Record<string, unknown>;
    const message = record['message'];
    const details = record['details'];
    return {
      ...(typeof message === 'string' && SAFE_ERROR_REASON.test(message)
        ? { reason: message }
        : {}),
      ...(typeof details === 'string' && details.length > 0 && details.length <= 254
        ? { details }
        : {}),
    };
  } catch {
    return {};
  }
}

export class DataResponseError extends Error {
  constructor() {
    super('La respuesta del servicio de datos no tiene el formato esperado.');
    this.name = 'DataResponseError';
  }
}

export class DataSubrequestLimitError extends Error {
  constructor(limit: number) {
    super(`Se superó el máximo de ${limit} llamadas a Supabase por petición.`);
    this.name = 'DataSubrequestLimitError';
  }
}

export class PostgrestDataClient implements DataClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly bearerToken: string | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly maxRequests: number;
  private requestsMade = 0;

  constructor(options: PostgrestClientOptions) {
    const supabaseUrl = options.supabaseUrl.trim().replace(/\/+$/, '');
    const apiKey = options.apiKey.trim();
    const bearerToken = options.bearerToken?.trim();

    if (!supabaseUrl || !apiKey) {
      throw new Error('El cliente de datos requiere URL y clave de API.');
    }

    this.baseUrl = supabaseUrl;
    this.apiKey = apiKey;
    this.bearerToken = undefined;
    if (bearerToken) {
      this.bearerToken = bearerToken;
    }
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.maxRequests = options.maxRequests ?? MAX_SUBREQUESTS_PER_REQUEST;
  }

  get requestCount(): number {
    return this.requestsMade;
  }

  async select<T>(table: string, query: SelectQuery, schema: ZodType<T>): Promise<T[]> {
    const params = new URLSearchParams();
    params.set('select', query.columns);
    for (const [column, expression] of Object.entries(query.filters ?? {})) {
      params.set(column, expression);
    }
    if (query.limit !== undefined) {
      params.set('limit', String(query.limit));
    }

    const url = `${this.baseUrl}/rest/v1/${encodeURIComponent(table)}?${params.toString()}`;
    return this.request(url, { method: 'GET' }, z.array(schema));
  }

  async rpc<T>(
    fn: string,
    args: Readonly<Record<string, unknown>>,
    schema: ZodType<T>,
  ): Promise<T> {
    const url = `${this.baseUrl}/rest/v1/rpc/${encodeURIComponent(fn)}`;
    return this.request(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      },
      schema,
    );
  }

  private async request<T>(url: string, init: RequestInit, schema: ZodType<T>): Promise<T> {
    if (this.requestsMade >= this.maxRequests) {
      throw new DataSubrequestLimitError(this.maxRequests);
    }
    this.requestsMade += 1;

    let response: Response;
    try {
      response = await this.fetchFn(url, {
        ...init,
        headers: {
          ...(init.headers as Record<string, string> | undefined),
          Accept: 'application/json',
          apikey: this.apiKey,
          ...(this.bearerToken === undefined
            ? {}
            : { Authorization: `Bearer ${this.bearerToken}` }),
        },
      });
    } catch {
      // Nunca incluir la URL de la petición ni las cabeceras: llevan el JWT.
      throw new DataUnavailableError();
    }

    if (!response.ok) {
      const info = await extractErrorInfo(response);
      throw new DataRequestError(response.status, info.reason, info.details);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new DataResponseError();
    }

    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      throw new DataResponseError();
    }
    return parsed.data;
  }
}

/** Crea el cliente PostgREST genérico; el módulo HTTP no debe llamarlo con service role. */
export function createPostgrestDataClient(options: PostgrestClientOptions): PostgrestDataClient {
  return new PostgrestDataClient(options);
}
