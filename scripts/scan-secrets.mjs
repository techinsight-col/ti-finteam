import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..');

const DEFAULT_TARGETS = [
  'apps/shell/dist/shell/browser',
  'apps/mfe-dashboard/dist/mfe-dashboard/browser',
  'apps/mfe-movimientos/dist/mfe-movimientos/browser',
  'apps/mfe-equipo/dist/mfe-equipo/browser',
];

const SECRET_ENV_VALUES = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET',
  'SUPABASE_DB_URL',
  'SUPABASE_DB_URL_DEV',
  'SUPABASE_DB_URL_PROD',
  'CLOUDFLARE_API_TOKEN',
];

const LITERAL_RULES = [
  {
    name: 'clave secreta de Supabase (sb_secret_)',
    pattern: /sb_secret_[A-Za-z0-9_-]{8,}/,
  },
  {
    name: 'referencia a variable secreta del servidor',
    pattern:
      /\b(?:SUPABASE_SERVICE_ROLE_KEY|SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET|SUPABASE_DB_URL(?:_DEV|_PROD)?|CLOUDFLARE_API_TOKEN|SUPABASE_JWT_SECRET)\b/,
  },
  {
    name: 'cadena de conexión PostgreSQL con credenciales',
    pattern: /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@[^\s"'`]+/,
  },
  {
    name: 'clave privada PEM',
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  },
  {
    name: 'token de GitHub',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/,
  },
];

const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;

function lineAt(content, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (content.charCodeAt(i) === 10) {
      line += 1;
    }
  }
  return line;
}

export function decodeJwtPayload(token) {
  const segment = token.split('.')[1];
  if (!segment) {
    return null;
  }
  try {
    const padded = segment
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(segment.length / 4) * 4, '=');
    return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

export function scanText(content, file = '<memoria>', env = process.env) {
  const violations = [];
  const seen = new Set();

  const report = (rule, index) => {
    const key = `${file}:${rule}:${index}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    violations.push({ file, line: lineAt(content, index), rule });
  };

  for (const rule of LITERAL_RULES) {
    const index = content.search(rule.pattern);
    if (index >= 0) {
      report(rule.name, index);
    }
  }

  for (const match of content.matchAll(new RegExp(JWT_PATTERN.source, 'g'))) {
    const payload = decodeJwtPayload(match[0]);
    const role = payload?.role ?? payload?.app_metadata?.role;
    if (role === 'service_role') {
      report('JWT con rol service_role', match.index ?? 0);
    }
  }

  for (const envKey of SECRET_ENV_VALUES) {
    const value = env[envKey]?.trim();
    if (value && value.length >= 8) {
      const index = content.indexOf(value);
      if (index >= 0) {
        report(`valor del secreto ${envKey}`, index);
      }
    }
  }

  return violations;
}

async function collectFiles(targetPath) {
  let info;
  try {
    info = await stat(targetPath);
  } catch {
    return null;
  }

  if (info.isFile()) {
    return [targetPath];
  }

  const files = [];
  const entries = await readdir(targetPath, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(entryPath)));
    } else if (entry.isFile()) {
      files.push(entryPath);
    }
  }
  return files;
}

async function main() {
  const args = process.argv.slice(2);
  const explicitTargets = args.length > 0;
  const targets = (explicitTargets ? args : DEFAULT_TARGETS).map((target) =>
    path.resolve(process.cwd(), target),
  );

  let scannedFiles = 0;
  let foundTarget = false;
  const violations = [];

  for (const target of targets) {
    const files = await collectFiles(target);
    if (!files) {
      if (explicitTargets) {
        console.error(`No existe el directorio o archivo a escanear: ${target}`);
        process.exitCode = 1;
      }
      continue;
    }
    foundTarget = true;
    for (const file of files) {
      const content = await readFile(file, 'utf8');
      scannedFiles += 1;
      violations.push(...scanText(content, file));
    }
  }

  if (!foundTarget) {
    console.error(
      'No se encontraron builds del frontend para escanear. Ejecuta primero "pnpm build".',
    );
    process.exitCode = 1;
    return;
  }

  if (violations.length > 0) {
    console.error('Posibles secretos encontrados en el build del frontend:');
    for (const violation of violations) {
      console.error(
        `- ${path.relative(repoRoot, violation.file)}:${violation.line}: ${violation.rule}`,
      );
    }
    process.exitCode = 1;
    return;
  }

  console.log(`Sin secretos en ${scannedFiles} archivo(s) del frontend.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  await main();
}
