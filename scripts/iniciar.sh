#!/bin/bash
# iniciar.sh - Arranca todo el sistema con un solo comando:
#   API de prediccion (puerto 8000) + backend con el dashboard (puerto 3000).
#
#   ./scripts/iniciar.sh          abre http://localhost:3000   (Ctrl+C apaga todo)
#   ./scripts/iniciar.sh prueba   compara la API contra las predicciones de EMR (con el sistema corriendo)
set -eu
cd "$(dirname "$0")/.."
[ -d venv ] && [ -d backend/node_modules ] || { echo "Falta preparar el entorno: ./scripts/preparar_entorno.sh"; exit 1; }
[ "${1:-}" = "prueba" ] && exec venv/bin/python api/prueba.py

API=""; BACK=""
apagar() { echo; echo "Apagando..."; kill $API $BACK 2>/dev/null || true; exit 0; }
trap apagar INT TERM

# espera hasta 30 s a que una direccion responda
esperar() { for i in $(seq 30); do curl -s "$1" >/dev/null && return 0; sleep 1; done; return 1; }

echo "[1/2] API de prediccion (puerto 8000)..."
venv/bin/python -m uvicorn api.app:app --port 8000 > /tmp/vuelos_api.log 2>&1 &
API=$!
esperar http://localhost:8000/salud || { echo "La API no arranco. Revisa /tmp/vuelos_api.log"; apagar; }

echo "[2/2] Backend y dashboard (puerto 3000)..."
node backend/server.js > /tmp/vuelos_backend.log 2>&1 &
BACK=$!
esperar http://localhost:3000/api/modelo || { echo "El backend no arranco. Revisa /tmp/vuelos_backend.log"; apagar; }

echo
echo "Listo. Abre http://localhost:3000"
echo "Para simular vuelos en tiempo real, en otra terminal: ./scripts/simular.sh 30"
echo "Ctrl+C para apagar todo."
wait
