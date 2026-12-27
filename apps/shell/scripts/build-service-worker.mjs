import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';

const shellRoot = path.resolve(import.meta.dirname, '..');
const browserDir = path.join(shellRoot, 'dist/shell/browser');
const sourcePath = path.join(shellRoot, 'service-worker/service-worker.ts');
const outputPath = path.join(browserDir, 'sw.js');

const excludedFiles = new Set([
  'sw.js',
  'config.json',
  'remoteEntry.json',
  '_headers',
  '_redirects',
  '3rdpartylicenses.txt',
]);

async function listFiles(directory, relativeDirectory = '') {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const relativePath = path.posix.join(relativeDirectory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFiles(path.join(directory, entry.name), relativePath)));
    } else if (entry.isFile() && !excludedFiles.has(relativePath)) {
      files.push(relativePath);
    }
  }

  return files.sort();
}

async function main() {
  const files = await listFiles(browserDir);

  for (const required of ['index.html', 'offline.html', 'manifest.webmanifest']) {
    if (!files.includes(required)) {
      throw new Error(`Falta el recurso requerido para el service worker: ${required}`);
    }
  }

  const hash = createHash('sha256');
  for (const file of files) {
    const contents = await readFile(path.join(browserDir, file));
    hash.update(file);
    hash.update(contents);
  }
  const version = hash.digest('hex').slice(0, 12);
  const precacheUrls = files.map((file) => `/${file}`);

  const source = await readFile(sourcePath, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName: sourcePath,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.None,
      strict: true,
      removeComments: false,
    },
  });

  const config = JSON.stringify({ version, precacheUrls }, null, 2);
  const output = [
    '/* Generado por scripts/build-service-worker.mjs. No editar a mano. */',
    `const __SW_CONFIG__ = ${config};`,
    outputText,
    '',
  ].join('\n');

  await writeFile(outputPath, output, 'utf8');

  console.log(
    `Service worker generado en ${outputPath} (versión ${version}, ${precacheUrls.length} recursos).`,
  );
}

await main();
