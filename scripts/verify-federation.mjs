import { readFile } from 'node:fs/promises';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..');

const apps = [
  { name: 'shell', entry: 'apps/shell/dist/shell/browser/remoteEntry.json' },
  {
    name: 'mfe-dashboard',
    entry: 'apps/mfe-dashboard/dist/mfe-dashboard/browser/remoteEntry.json',
  },
  {
    name: 'mfe-movimientos',
    entry: 'apps/mfe-movimientos/dist/mfe-movimientos/browser/remoteEntry.json',
  },
  {
    name: 'mfe-equipo',
    entry: 'apps/mfe-equipo/dist/mfe-equipo/browser/remoteEntry.json',
  },
];

const hostRequiredShared = [
  '@angular/core',
  '@angular/common',
  '@angular/router',
  'rxjs',
  '@finteam/http-client',
];
const remoteRequiredShared = ['@angular/core', 'rxjs', '@finteam/http-client'];

async function readJson(relativePath) {
  const content = await readFile(path.join(repoRoot, relativePath), 'utf8');
  return JSON.parse(content);
}

function findShared(remoteEntry, packageName) {
  return remoteEntry.shared?.find((entry) => entry.packageName === packageName);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function assertSharedIsSingleton(appName, shared) {
  assert(shared.singleton === true, `${appName}: ${shared.packageName} no es singleton.`);
  assert(shared.strictVersion === true, `${appName}: ${shared.packageName} no usa strictVersion.`);
}

function assertMatchesHost(appName, shared, hostShared) {
  assert(hostShared, `El host no declara ${shared.packageName}, requerido por ${appName}.`);
  assertSharedIsSingleton('shell', hostShared);
  assertSharedIsSingleton(appName, shared);
  assert(
    shared.version === hostShared.version,
    `${appName}: ${shared.packageName} usa versión ${shared.version} y el host ${hostShared.version}.`,
  );
  assert(
    shared.requiredVersion === hostShared.requiredVersion,
    `${appName}: ${shared.packageName} requiere ${shared.requiredVersion} y el host ${hostShared.requiredVersion}.`,
  );
}

const entries = new Map();
for (const app of apps) {
  entries.set(app.name, await readJson(app.entry));
}

const hostEntry = entries.get('shell');

for (const packageName of hostRequiredShared) {
  const hostShared = findShared(hostEntry, packageName);
  assert(hostShared, `El host no declara ${packageName} como dependencia compartida.`);
  assertSharedIsSingleton('shell', hostShared);
}

for (const shared of hostEntry.shared ?? []) {
  assertSharedIsSingleton('shell', shared);
}

for (const app of apps.filter((item) => item.name !== 'shell')) {
  const remoteEntry = entries.get(app.name);

  for (const packageName of remoteRequiredShared) {
    const remoteShared = findShared(remoteEntry, packageName);
    assert(remoteShared, `${app.name} no comparte ${packageName}.`);
  }

  for (const remoteShared of remoteEntry.shared ?? []) {
    assertMatchesHost(app.name, remoteShared, findShared(hostEntry, remoteShared.packageName));
  }

  const expose = remoteEntry.exposes?.find((item) => item.key === './Component');
  assert(expose, `${app.name} no expone ./Component.`);

  const browserDir = path.dirname(path.join(repoRoot, app.entry));
  const exposedFile = path.join(browserDir, expose.outFileName);
  const exposedCode = await readFile(exposedFile, 'utf8');
  assert(
    /from\s*["']@angular\/core["']/.test(exposedCode),
    `${app.name}: el módulo expuesto no importa @angular/core como externo compartido.`,
  );
}

console.log(
  `Federación verificada: ${hostRequiredShared.join(', ')} son singleton con strictVersion, los remotos comparten las mismas versiones que el Shell y reutilizan el cliente HTTP compartido.`,
);
