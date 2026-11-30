#!/bin/bash
# iniciar.sh - Arranca una parte del proyecto sin tener que activar el venv ni buscar la carpeta.
#   ./scripts/iniciar.sh api                     API de prediccion   (puerto 8000)
#   ./scripts/iniciar.sh backend                 Backend Express     (puerto 3000)
#   ./scripts/iniciar.sh dashboard               Dashboard           (puerto 8080)
#   ./scripts/iniciar.sh prueba                  Compara la API contra las predicciones de EMR
#   ./scripts/iniciar.sh consumidor [opciones]   Kinesis: lee el stream y guarda en MongoDB
#   ./scripts/iniciar.sh productor  [opciones]   Kinesis: manda vuelos al stream
# Cada una se deja corriendo en su propia terminal (Ctrl+C para detenerla).
set -eu
cd "$(dirname "$0")/.."
[ -d venv ] || { echo "Falta el venv: corre primero ./scripts/preparar_entorno.sh"; exit 1; }
source venv/bin/activate

PARTE="${1:-}"
[ $# -gt 0 ] && shift
case "$PARTE" in
  api)        exec uvicorn api.app:app --port 8000 ;;
  backend)    cd backend && exec node server.js ;;
  dashboard)  cd web && exec python3 -m http.server 8080 ;;
  prueba)     exec python api/prueba.py ;;
  consumidor) exec python streaming/consumidor.py "$@" ;;
  productor)  exec python streaming/productor.py "$@" ;;
  *) sed -n '2,10p' "$0"; exit 1 ;;
esac
