import { cp, rm } from 'node:fs/promises';
import path from 'node:path';

const shellRoot = path.resolve(import.meta.dirname, '..');
const sourceDir = path.join(shellRoot, 'dist/shell/browser');
const targetDir = path.join(shellRoot, '.e2e-dist');

// Copia el build de producción fuera de dist/ porque el dev-server de
// Native Federation escribe su build de desarrollo en dist/shell/browser.
await rm(targetDir, { recursive: true, force: true });
await cp(sourceDir, targetDir, { recursive: true });

console.log(`Build de producción copiado para e2e en ${targetDir}`);
