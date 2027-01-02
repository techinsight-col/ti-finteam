import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcRoot = path.join(apiRoot, 'src');
const cronRoot = path.join(srcRoot, 'cron');

async function listTypeScriptFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listTypeScriptFiles(fullPath)));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('aislamiento del cliente con service role (ADR-005 / US-1.5)', () => {
  it('solo el módulo del cron puede importar o referenciar la clave de service role', async () => {
    const files = await listTypeScriptFiles(srcRoot);
    const offenders: string[] = [];

    for (const file of files) {
      if (file.startsWith(cronRoot)) {
        continue;
      }
      const content = await readFile(file, 'utf8');
      const relative = path.relative(apiRoot, file);
      // El único archivo fuera del cron que puede nombrarlo es el punto de
      // entrada del Worker, para registrar el evento `scheduled` (US-1.18).
      const entrypointImport = /from\s+["']\.\/cron\/handler["']/;
      const referencesCron = /["'][^'"\n]*cron[^'"\n]*["']/.test(
        content.replace(entrypointImport, ''),
      );
      if (
        content.includes('SUPABASE_SERVICE_ROLE_KEY') ||
        /service[_-]role/i.test(content) ||
        referencesCron ||
        (file !== path.join(srcRoot, 'index.ts') && entrypointImport.test(content))
      ) {
        offenders.push(relative);
      }
    }

    expect(offenders).toEqual([]);
  });

  it('el entorno de ejemplo del módulo HTTP no contiene la clave de service role', async () => {
    const example = await readFile(path.join(apiRoot, '.dev.vars.example'), 'utf8');
    expect(example).toContain('SUPABASE_ANON_KEY');
    expect(example).not.toMatch(/SERVICE_ROLE/i);
  });

  it('existe el módulo aislado del cron con el único cliente privilegiado', async () => {
    const cronFiles = await listTypeScriptFiles(cronRoot);
    expect(cronFiles.some((file) => file.endsWith('service-role-client.ts'))).toBe(true);
  });
});
