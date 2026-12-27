import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  fetchRemoteAuth,
  parseJsonc,
  validateJwks,
  validateLocalAuthConfig,
  validateRemoteAuthSettings,
} from './verify-auth-config.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const validRemoteSettings = {
  external: {
    google: true,
    email: false,
    anonymous_users: false,
  },
  disable_signup: false,
};

const validJwks = {
  keys: [
    {
      alg: 'ES256',
      crv: 'P-256',
      ext: true,
      key_ops: ['verify'],
      kid: 'kid-de-prueba',
      kty: 'EC',
      use: 'sig',
      x: 'x-de-prueba',
      y: 'y-de-prueba',
    },
  ],
};

test('la configuración local de supabase/config.jsonc cumple US-1.1', async () => {
  const content = await readFile(path.join(repoRoot, 'supabase/config.jsonc'), 'utf8');
  const config = parseJsonc(content);

  assert.deepEqual(validateLocalAuthConfig(config), []);
});

test('parseJsonc ignora comentarios y comas finales sin romper URLs', () => {
  const parsed = parseJsonc(`{
    // comentario de línea
    "url": "https://ejemplo.test/auth/v1", /* comentario de bloque */
    "lista": ["a", "b",],
  }`);

  assert.deepEqual(parsed, { url: 'https://ejemplo.test/auth/v1', lista: ['a', 'b'] });
});

test('la validación local detecta proveedores, credenciales y redirecciones inválidas', () => {
  const invalid = {
    auth: {
      site_url: 'https://finteam-shell-dev.pages.dev',
      additional_redirect_urls: ['http://localhost:4200', 'https://otro.example'],
      enable_signup: false,
      email: { enabled: true },
      external: {
        google: {
          enabled: false,
          client_id: 'cliente-literal',
          secret: 'secreto-literal',
        },
      },
    },
  };

  const errors = validateLocalAuthConfig(invalid);

  assert.equal(errors.length, 7);
  assert.ok(errors.some((error) => error.includes('site_url')));
  assert.ok(errors.some((error) => error.includes('additional_redirect_urls')));
  assert.ok(errors.some((error) => error.includes('enable_signup')));
  assert.ok(errors.some((error) => error.includes('email.enabled')));
  assert.ok(errors.some((error) => error.includes('google.enabled')));
  assert.ok(errors.some((error) => error.includes('client_id')));
  assert.ok(errors.some((error) => error.includes('secret')));
});

test('la validación remota acepta Google habilitado, email deshabilitado y ES256', () => {
  assert.deepEqual(validateRemoteAuthSettings(validRemoteSettings), []);
  assert.deepEqual(validateJwks(validJwks), []);
});

test('la validación remota detecta email habilitado, Google deshabilitado y registro anónimo', () => {
  const errors = validateRemoteAuthSettings({
    external: { google: false, email: true, anonymous_users: true },
    disable_signup: true,
  });

  assert.equal(errors.length, 4);
  assert.ok(errors.some((error) => error.includes('Google')));
  assert.ok(errors.some((error) => error.includes('correo')));
  assert.ok(errors.some((error) => error.includes('disable_signup')));
  assert.ok(errors.some((error) => error.includes('anónimos')));
});

test('la validación de JWKS rechaza claves simétricas, algoritmos no permitidos y JWKS vacío', () => {
  assert.equal(validateJwks({ keys: [] }).length, 1);
  assert.equal(validateJwks({}).length, 1);

  const symmetric = validateJwks({
    keys: [{ alg: 'HS256', kid: 'simetrica', kty: 'oct' }],
  });
  assert.equal(symmetric.length, 1);
  assert.ok(symmetric[0].includes('no permitida'));

  const rsa = validateJwks({
    keys: [{ alg: 'RS256', kid: 'rsa', kty: 'RSA' }],
  });
  assert.equal(rsa.length, 1);

  const missingKid = validateJwks({ keys: [{ alg: 'ES256', crv: 'P-256', kty: 'EC' }] });
  assert.equal(missingKid.length, 1);
  assert.ok(missingKid[0].includes('kid'));
});

test('fetchRemoteAuth consulta settings y JWKS con la clave anon', async () => {
  const requests = [];
  const fetchImpl = async (url, options) => {
    requests.push({ url, headers: options.headers });
    if (url.endsWith('/auth/v1/settings')) {
      return new Response(JSON.stringify(validRemoteSettings), { status: 200 });
    }
    if (url.endsWith('/auth/v1/.well-known/jwks.json')) {
      return new Response(JSON.stringify(validJwks), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };

  const result = await fetchRemoteAuth({
    supabaseUrl: 'https://proyecto.supabase.co/',
    anonKey: 'clave-publica-de-prueba',
    fetchImpl,
  });

  assert.deepEqual(result.errors, []);
  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert.equal(request.headers.apikey, 'clave-publica-de-prueba');
    assert.ok(request.url.startsWith('https://proyecto.supabase.co/auth/v1/'));
  }
});
