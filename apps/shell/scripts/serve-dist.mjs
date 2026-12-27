import { createReadStream } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';

const shellRoot = path.resolve(import.meta.dirname, '..');
const browserDir = path.resolve(process.argv[2] ?? path.join(shellRoot, 'dist/shell/browser'));
const host = process.env['HOST'] ?? '127.0.0.1';
const port = Number(process.env['PORT'] ?? 4173);

const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

const noCachePaths = new Set(['/index.html', '/sw.js', '/config.json', '/remoteEntry.json']);

try {
  await access(browserDir);
} catch {
  console.error(
    `No existe el directorio de build: ${browserDir}. Ejecuta primero "pnpm build" (o "pnpm test:e2e" para las pruebas).`,
  );
  process.exit(1);
}

async function resolveFile(urlPath) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(urlPath);
  } catch {
    return null;
  }

  const relativePath = decodedPath.replace(/^\/+/, '');
  const candidate = path.resolve(browserDir, relativePath);

  if (candidate !== browserDir && !candidate.startsWith(`${browserDir}${path.sep}`)) {
    return null;
  }

  try {
    const fileStat = await stat(candidate);
    if (fileStat.isFile()) {
      return { filePath: candidate, requestPath: decodedPath };
    }
  } catch {
    // Se resuelve abajo con el fallback del SPA.
  }

  return null;
}

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' });
    response.end();
    return;
  }

  const requestUrl = new URL(request.url ?? '/', `http://${host}:${port}`);
  let resolved = await resolveFile(requestUrl.pathname);
  let isFallback = false;

  if (!resolved) {
    resolved = await resolveFile('/index.html');
    isFallback = true;
  }

  if (!resolved) {
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('No se encontró index.html en el build.');
    return;
  }

  const extension = path.extname(resolved.filePath).toLowerCase();
  const headers = {
    'Content-Type': contentTypes[extension] ?? 'application/octet-stream',
    'Cache-Control':
      isFallback || noCachePaths.has(resolved.requestPath) || noCachePaths.has(requestUrl.pathname)
        ? 'no-store'
        : 'public, max-age=3600',
  };

  const fileStat = await stat(resolved.filePath);
  headers['Content-Length'] = String(fileStat.size);

  response.writeHead(200, headers);
  if (request.method === 'HEAD') {
    response.end();
    return;
  }

  createReadStream(resolved.filePath).pipe(response);
});

server.listen(port, host, () => {
  console.log(`Shell de producción sirviéndose en http://${host}:${port}`);
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
