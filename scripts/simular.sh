#!/bin/bash
# simular.sh - Simulacion completa de vuelos en tiempo real con un solo comando.
#   ./scripts/simular.sh [N]      manda N vuelos (30 por defecto)
#
# Crea el stream de Kinesis, arranca el consumidor, manda los vuelos, espera a que se procesen
# y BORRA el stream al terminar (aunque algo falle o se presione Ctrl+C).
# Requisitos: el sistema corriendo (./scripts/iniciar.sh) y credenciales de AWS Academy activas.
set -eu
cd "$(dirname "$0")/.."
N="${1:-30}"
PY=venv/bin/python

curl -s http://localhost:8000/salud >/dev/null || { echo "El sistema no esta corriendo. Primero: ./scripts/iniciar.sh"; exit 1; }
aws sts get-caller-identity >/dev/null 2>&1 || { echo "No hay credenciales de AWS validas: inicia el lab y copia AWS Details a ~/.aws/credentials"; exit 1; }

CONS=""
limpiar() {
  [ -n "$CONS" ] && kill $CONS 2>/dev/null || true
  echo "Borrando el stream..."
  ./streaming/stream.sh borrar >/dev/null 2>&1 && echo "Stream borrado." \
    || echo "AVISO: no se pudo borrar el stream. Borralo a mano: ./streaming/stream.sh borrar"
}
trap limpiar EXIT

echo "[1/4] Creando el stream de Kinesis..."
./streaming/stream.sh estado >/dev/null 2>&1 || ./streaming/stream.sh crear

echo "[2/4] Arrancando el consumidor..."
$PY streaming/consumidor.py --limpiar --max "$N" &
CONS=$!
sleep 5        # tiempo para que el consumidor se conecte (solo lee vuelos nuevos)

echo "[3/4] Mandando $N vuelos, uno por segundo. Velos en http://localhost:3000 (pestana Tiempo real)"
$PY streaming/productor.py --n "$N" --pausa 1

echo "[4/4] Esperando a que se procesen los ultimos vuelos..."
for i in $(seq 30); do kill -0 $CONS 2>/dev/null || break; sleep 1; done
wait $CONS 2>/dev/null || true
CONS=""
