import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const outputPath = path.resolve(
  process.cwd(),
  process.argv[2] ?? path.join(repoRoot, 'apps/shell/dist/shell/browser/config.json'),
);

const defaults = {
  FT_API_BASE_URL: 'http://127.0.0.1:8787/api/v1',
  FT_REMOTE_DASHBOARD_URL: 'http://127.0.0.1:4201',
  FT_REMOTE_MOVIMIENTOS_URL: 'http://127.0.0.1:4202',
};

const config = Object.fromEntries(
  Object.entries(defaults).map(([key, fallback]) => [
    key,
    (process.env[key] ?? fallback).trim().replace(/\/+$/, ''),
  ]),
);

await mkdir(path.dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');

console.log(`Configuración de runtime escrita en ${outputPath}`);
