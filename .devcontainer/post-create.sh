#!/usr/bin/env bash
set -euo pipefail

echo "==> Habilitando pnpm con Corepack..."
corepack enable pnpm

echo "==> Instalando dependencias del monorepo..."
pnpm install --frozen-lockfile

if ! command -v opencode >/dev/null 2>&1 && [ ! -x "$HOME/.opencode/bin/opencode" ]; then
  echo "==> Instalando OpenCode CLI..."
  curl -fsSL https://opencode.ai/v2/install | bash
else
  echo "==> OpenCode CLI ya está instalado."
fi

export PATH="$HOME/.opencode/bin:$PATH"

echo "==> Entorno listo:"
echo "    Node:     $(node -v)"
echo "    pnpm:     $(pnpm -v)"
echo "    OpenCode: $(opencode --version 2>/dev/null || echo 'instalado en ~/.opencode/bin/opencode')"
