#!/usr/bin/env bash
set -euo pipefail

# 1. Instalar OpenCode CLI primero (independiente de corepack/pnpm)
if ! command -v opencode >/dev/null 2>&1 && [ ! -x "$HOME/.opencode/bin/opencode" ]; then
  echo "==> Instalando OpenCode CLI..."
  curl -fsSL https://opencode.ai/v2/install | bash
else
  echo "==> OpenCode CLI ya está instalado."
fi

# Asegurar que opencode esté en /usr/local/bin para que funcione en cualquier shell
if [ -x "$HOME/.opencode/bin/opencode" ]; then
  if [ -w /usr/local/bin ]; then
    ln -sf "$HOME/.opencode/bin/opencode" /usr/local/bin/opencode
  elif command -v sudo >/dev/null 2>&1; then
    sudo ln -sf "$HOME/.opencode/bin/opencode" /usr/local/bin/opencode || true
  fi
fi

export PATH="$HOME/.opencode/bin:$PATH"

# 2. Habilitar pnpm (Corepack si está disponible; si no, npm global)
echo "==> Configurando pnpm..."
if command -v pnpm >/dev/null 2>&1; then
  echo "    pnpm ya disponible: $(pnpm -v)"
elif command -v corepack >/dev/null 2>&1 && corepack enable pnpm 2>/dev/null; then
  echo "    pnpm habilitado con Corepack."
else
  echo "    Instalando pnpm@10 con npm..."
  npm install -g pnpm@10
fi

# 3. Instalar dependencias del monorepo
echo "==> Instalando dependencias del monorepo..."
pnpm install --frozen-lockfile

echo "==> Entorno listo:"
echo "    Node:     $(node -v)"
echo "    pnpm:     $(pnpm -v)"
echo "    OpenCode: $(opencode --version 2>/dev/null || echo 'instalado en ~/.opencode/bin/opencode')"
