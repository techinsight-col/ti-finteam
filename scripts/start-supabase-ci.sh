#!/usr/bin/env bash
set -euo pipefail

# En runners de CI el arranque de Supabase puede fallar de forma transitoria
# porque otro proceso o contenedor deje ocupado el puerto 54322. Reintentamos
# limpiando los contenedores de Supabase entre intentos.
attempts=3
for attempt in $(seq 1 "$attempts"); do
  if pnpm db:start; then
    exit 0
  fi

  echo "::warning::No se pudo levantar Supabase local (intento ${attempt}/${attempts}). Limpiando contenedores y reintentando..." >&2
  pnpm supabase stop --no-backup >/dev/null 2>&1 || true
  if [ "$attempt" -lt "$attempts" ]; then
    sleep 5
  fi
done

echo "::error::No se pudo levantar Supabase local tras ${attempts} intentos." >&2
exit 1
