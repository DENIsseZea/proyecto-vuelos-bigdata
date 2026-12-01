#!/bin/bash
# iniciar.sh - Arranca todo el sistema con un solo comando:
#   API de prediccion (puerto 8000) + backend con el dashboard (puerto 3000).
#
#   ./scripts/iniciar.sh          abre http://localhost:3000   (Ctrl+C apaga todo)
#   ./scripts/iniciar.sh prueba   compara la API contra las predicciones de EMR (con el sistema corriendo)
set -eu
cd "$(dirname "$0")/.."
[ -d venv ] || { echo "Falta preparar Python: ./scripts/preparar_entorno.sh"; exit 1; }

API=""; BACK=""
if [ "${1:-}" = "prueba" ]; then
  if ! curl --fail --silent --show-error --max-time 2 http://localhost:8000/salud >/dev/null 2>&1; then
    echo "La API no responde en http://localhost:8000. Arrancala primero con ./scripts/iniciar.sh." >&2
    exit 1
  fi
  exec venv/bin/python api/prueba.py
fi

[ -d backend/node_modules ] || { echo "Faltan dependencias del backend: ./scripts/preparar_entorno.sh"; exit 1; }
command -v curl >/dev/null 2>&1 || { echo "Falta curl."; exit 1; }
command -v node >/dev/null 2>&1 || { echo "Falta Node.js en WSL (version 18 o superior)."; exit 1; }

puerto_ocupado() {
  if command -v ss >/dev/null 2>&1; then
    ss -H -ltn | awk -v puerto=":$1" '$4 ~ (puerto "$") { ocupado=1 } END { exit !ocupado }'
  else
    curl --silent --max-time 1 "http://localhost:$1/" >/dev/null 2>&1
  fi
}

if puerto_ocupado 8000; then
  echo "El puerto 8000 ya esta ocupado. Deten el proceso que lo usa antes de iniciar el sistema." >&2
  exit 1
fi
if puerto_ocupado 3000; then
  echo "El puerto 3000 ya esta ocupado. Deten el proceso que lo usa antes de iniciar el sistema." >&2
  exit 1
fi

apagar() {
  local estado=$?
  trap - EXIT INT TERM
  echo
  echo "Apagando..."
  [ -z "$BACK" ] || kill "$BACK" 2>/dev/null || true
  [ -z "$API" ] || kill "$API" 2>/dev/null || true
  [ -z "$BACK" ] || wait "$BACK" 2>/dev/null || true
  [ -z "$API" ] || wait "$API" 2>/dev/null || true
  exit "$estado"
}
trap apagar EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# espera hasta 30 s a que una direccion responda
esperar() {
  local url=$1 pid=$2
  for i in $(seq 30); do
    curl --fail --silent --max-time 2 "$url" >/dev/null 2>&1 && return 0
    kill -0 "$pid" 2>/dev/null || return 1
    sleep 1
  done
  return 1
}

echo "[1/2] API de prediccion (puerto 8000)..."
venv/bin/python -m uvicorn api.app:app --port 8000 > /tmp/vuelos_api.log 2>&1 &
API=$!
esperar http://localhost:8000/salud "$API" || { echo "La API no arranco. Revisa /tmp/vuelos_api.log"; exit 1; }

echo "[2/2] Backend y dashboard (puerto 3000)..."
node backend/server.js > /tmp/vuelos_backend.log 2>&1 &
BACK=$!
esperar http://localhost:3000/api/modelo "$BACK" || { echo "El backend no arranco. Revisa /tmp/vuelos_backend.log"; exit 1; }

echo
echo "Listo. Abre http://localhost:3000"
echo "Para simular vuelos en tiempo real, en otra terminal: ./scripts/simular.sh 30"
echo "Ctrl+C para apagar todo."
if wait -n "$API" "$BACK"; then
  echo "Un servicio termino inesperadamente." >&2
else
  estado=$?
  echo "Un servicio termino con error (codigo $estado). Revisa /tmp/vuelos_api.log y /tmp/vuelos_backend.log." >&2
fi
exit 1
