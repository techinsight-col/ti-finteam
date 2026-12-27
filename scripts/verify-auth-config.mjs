import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const scriptPath = fileURLToPath(import.meta.url);
const repoRoot = path.resolve(path.dirname(scriptPath), '..');

export const LOCAL_SITE_URL = 'http://localhost:4200';
export const GOOGLE_CLIENT_ID_ENV = 'env(SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID)';
export const GOOGLE_SECRET_ENV = 'env(SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET)';
const ALLOWED_JWT_ALGORITHMS = new Set(['ES256']);

/**
 * Quita comentarios de línea y de bloque y comas finales de un JSONC sin tocar
 * el contenido de las cadenas.
 */
export function parseJsonc(text) {
  let withoutComments = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];

    if (inString) {
      withoutComments += char;
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      withoutComments += char;
      continue;
    }

    if (char === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') {
        i += 1;
      }
      if (i < text.length) {
        withoutComments += '\n';
      }
      continue;
    }

    if (char === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
        i += 1;
      }
      i += 1;
      continue;
    }

    withoutComments += char;
  }

  let cleaned = '';
  inString = false;
  escaped = false;

  for (let i = 0; i < withoutComments.length; i += 1) {
    const char = withoutComments[i];

    if (inString) {
      cleaned += char;
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
      cleaned += char;
      continue;
    }

    if (char === ',') {
      let j = i + 1;
      while (j < withoutComments.length && /\s/.test(withoutComments[j])) {
        j += 1;
      }
      if (withoutComments[j] === '}' || withoutComments[j] === ']') {
        continue;
      }
    }

    cleaned += char;
  }

  return JSON.parse(cleaned);
}

export function validateLocalAuthConfig(config) {
  const errors = [];
  const auth = config?.auth ?? {};
  const google = auth.external?.google ?? {};
  const redirects = Array.isArray(auth.additional_redirect_urls)
    ? auth.additional_redirect_urls
    : [];

  if (auth.site_url !== LOCAL_SITE_URL) {
    errors.push(`auth.site_url debe ser ${LOCAL_SITE_URL} (actual: ${auth.site_url ?? 'vacío'}).`);
  }

  if (redirects.length !== 1 || redirects[0] !== LOCAL_SITE_URL) {
    errors.push(
      `auth.additional_redirect_urls debe contener solo ${LOCAL_SITE_URL} (actual: ${JSON.stringify(redirects)}).`,
    );
  }

  if (auth.enable_signup === false) {
    errors.push(
      'auth.enable_signup debe permanecer habilitado para que Google pueda crear cuentas nuevas.',
    );
  }

  if (auth.email?.enabled !== false) {
    errors.push(
      'auth.email.enabled debe ser false: el registro con correo y contraseña está prohibido.',
    );
  }

  if (auth.external?.google?.enabled !== true) {
    errors.push(
      'auth.external.google.enabled debe ser true: Google es el único proveedor de acceso.',
    );
  }

  if (google.client_id !== GOOGLE_CLIENT_ID_ENV) {
    errors.push(
      `auth.external.google.client_id debe usar ${GOOGLE_CLIENT_ID_ENV} y no un valor literal.`,
    );
  }

  if (google.secret !== GOOGLE_SECRET_ENV) {
    errors.push(
      `auth.external.google.secret debe usar ${GOOGLE_SECRET_ENV} y no un valor literal.`,
    );
  }

  return errors;
}

export function validateRemoteAuthSettings(settings) {
  const errors = [];
  const external = settings?.external ?? {};

  if (external.google !== true) {
    errors.push('El proveedor Google no está habilitado en Supabase Auth.');
  }

  if (external.email !== false) {
    errors.push('El proveedor de correo y contraseña está habilitado; debe estar deshabilitado.');
  }

  if (settings?.disable_signup === true) {
    errors.push(
      'disable_signup está activo; debe estar desactivado para permitir altas con Google.',
    );
  }

  if (external.anonymous_users === true) {
    errors.push('Los inicios de sesión anónimos están habilitados; deben estar deshabilitados.');
  }

  return errors;
}

export function validateJwks(jwks) {
  const errors = [];
  const keys = Array.isArray(jwks?.keys) ? jwks.keys : [];

  if (keys.length === 0) {
    errors.push(
      'El JWKS está vacío: el proyecto no usa claves de firma asimétricas (ver ADR-018).',
    );
    return errors;
  }

  for (const key of keys) {
    if (key?.kty === 'oct' || !ALLOWED_JWT_ALGORITHMS.has(key?.alg)) {
      errors.push(
        `Clave JWKS no permitida (alg=${key?.alg ?? 'desconocido'}, kty=${key?.kty ?? 'desconocido'}): solo se admite ES256 asimétrica.`,
      );
    } else if (typeof key.kid !== 'string' || key.kid.trim() === '') {
      errors.push('Clave JWKS ES256 sin kid; no se puede resolver durante la rotación.');
    } else if (key.alg === 'ES256' && (key.kty !== 'EC' || key.crv !== 'P-256')) {
      errors.push('La clave ES256 debe ser EC sobre la curva P-256.');
    }
  }

  return errors;
}

export async function fetchRemoteAuth({ supabaseUrl, anonKey, fetchImpl = fetch }) {
  const baseUrl = supabaseUrl.trim().replace(/\/+$/, '');
  const headers = { apikey: anonKey.trim() };
  const [settingsResponse, jwksResponse] = await Promise.all([
    fetchImpl(`${baseUrl}/auth/v1/settings`, { headers }),
    fetchImpl(`${baseUrl}/auth/v1/.well-known/jwks.json`, { headers }),
  ]);

  if (!settingsResponse.ok) {
    throw new Error(
      `No se pudo leer /auth/v1/settings (HTTP ${settingsResponse.status}). Revisa la URL y la clave anon.`,
    );
  }

  if (!jwksResponse.ok) {
    throw new Error(`No se pudo leer el JWKS (HTTP ${jwksResponse.status}).`);
  }

  const settings = await settingsResponse.json();
  const jwks = await jwksResponse.json();
  const errors = [...validateRemoteAuthSettings(settings), ...validateJwks(jwks)];

  return { settings, jwks, errors };
}

function parseArgs(argv) {
  const args = { remote: false, url: '', anonKey: '' };

  for (let i = 0; i < argv.length; i += 1) {
    const current = argv[i];
    if (current === '--remote') {
      args.remote = true;
    } else if (current === '--url') {
      args.url = argv[i + 1] ?? '';
      i += 1;
    } else if (current === '--anon-key') {
      args.anonKey = argv[i + 1] ?? '';
      i += 1;
    } else {
      throw new Error(`Argumento no reconocido: ${current}`);
    }
  }

  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.remote) {
    if (!args.url || !args.anonKey) {
      throw new Error('Uso remoto: --remote --url <url-supabase> --anon-key <clave-anon>.');
    }

    const { jwks, errors } = await fetchRemoteAuth({
      supabaseUrl: args.url,
      anonKey: args.anonKey,
    });

    if (errors.length > 0) {
      console.error(`Configuración de Auth remota inválida en ${args.url}:`);
      for (const error of errors) {
        console.error(`- ${error}`);
      }
      process.exitCode = 1;
      return;
    }

    const kids = jwks.keys.map((key) => `${key.alg}:${key.kid}`).join(', ');
    console.log(`Configuración de Auth remota válida en ${args.url}`);
    console.log(`Claves de firma JWKS: ${kids}`);
    console.log('Recuerda revisar a mano en el dashboard la lista de Redirect URLs y el Site URL.');
    return;
  }

  const configPath = path.join(repoRoot, 'supabase/config.jsonc');
  const config = parseJsonc(await readFile(configPath, 'utf8'));
  const errors = validateLocalAuthConfig(config);

  if (errors.length > 0) {
    console.error('Configuración local de Supabase Auth inválida:');
    for (const error of errors) {
      console.error(`- ${error}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(
    'Configuración local de Supabase Auth válida (Google habilitado, email deshabilitado).',
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
