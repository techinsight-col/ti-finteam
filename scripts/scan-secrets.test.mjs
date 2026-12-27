import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { decodeJwtPayload, scanText } from './scan-secrets.mjs';

function makeJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.firma-de-prueba`;
}

test('detecta un JWT con rol service_role y permite uno anon', () => {
  const serviceRole = makeJwt({ role: 'service_role', ref: 'finteam-dev' });
  const anon = makeJwt({ role: 'anon', ref: 'finteam-dev' });

  assert.equal(decodeJwtPayload(serviceRole).role, 'service_role');
  assert.equal(scanText(`const token = "${serviceRole}";`).length, 1);
  assert.equal(scanText(`const token = "${anon}";`).length, 0);
});

test('detecta claves secretas, cadenas con credenciales y nombres de variables secretas', () => {
  const cases = [
    'sb_secret_abcdefghijklmnop',
    'postgresql://postgres:password@db.example.supabase.co:5432/postgres',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET',
    '-----BEGIN PRIVATE KEY-----',
    'ghp_1234567890abcdefghijklmnopqrstuv',
  ];

  for (const value of cases) {
    assert.ok(scanText(`const leaked = "${value}";`).length > 0, `no detectó: ${value}`);
  }
});

test('detecta valores de secretos inyectados por entorno', () => {
  const env = { SUPABASE_SERVICE_ROLE_KEY: 'valor-super-secreto-123' };
  const violations = scanText('const key = "valor-super-secreto-123";', 'bundle.js', env);
  assert.equal(violations[0].rule, 'valor del secreto SUPABASE_SERVICE_ROLE_KEY');
});

test('reporta archivo, línea y absoluta', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'finteam-scan-'));
  try {
    await mkdir(path.join(dir, 'nested'), { recursive: true });
    const file = path.join(dir, 'nested', 'main.js');
    await writeFile(file, 'linea uno\nconst k = "SUPABASE_SERVICE_ROLE_KEY";\n', 'utf8');

    const violations = scanText(await readFile(file, 'utf8'), file);
    assert.equal(violations.length, 1);
    assert.equal(violations[0].line, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
