#!/bin/bash
# preparar_entorno.sh - Deja listo el entorno para correr API, backend y Kinesis. Se corre UNA vez.
#   ./scripts/preparar_entorno.sh
# Crea el venv de Python, instala las librerias y revisa que no falte nada.
set -eu
cd "$(dirname "$0")/.."

command -v python3 >/dev/null || { echo "ERROR: falta python3"; exit 1; }

echo "[1/3] Entorno virtual de Python (venv)"
if [ ! -d venv ]; then
  python3 -m venv venv || { echo "ERROR: instala primero:  sudo apt install python3-full python3-venv"; exit 1; }
fi
venv/bin/pip install -q --upgrade pip
venv/bin/pip install -q -r api/requirements.txt -r streaming/requirements.txt
echo "      listo"

echo "[2/3] Backend (Node.js)"
if command -v npm >/dev/null; then
  (cd backend && npm install --silent)
  echo "      listo"
else
  echo "      AVISO: no hay Node.js/npm (se necesita version 18 o mas para el backend). Instalalo con nvm."
fi

echo "[3/3] Archivos que NO estan en Git"
falta=0
if [ -f compartir/modelo/modelo.txt ] && [ -f compartir/airports.dat ]; then
  echo "      compartir/ ........ OK"
else
  echo "      compartir/ ........ FALTA: descomprime compartir_vuelos.zip (Drive del equipo) en la raiz del repo"
  falta=1
fi
if [ -f .env ] && grep -q '^MONGO_URI=' .env; then
  echo "      .env .............. OK"
else
  echo "      .env .............. FALTA: crea el archivo .env en la raiz (ver docs/COMO_EJECUTAR.md)"
  falta=1
fi
if [ -f .env ] && grep -q '^AIRLABS_API_KEY=.' .env; then
  echo "      AirLabs API ....... OK"
else
  echo "      AirLabs API ....... FALTA: agrega AIRLABS_API_KEY al .env (ver docs/COMO_EJECUTAR.md)"
  falta=1
fi
command -v aws >/dev/null && echo "      AWS CLI ........... OK (solo hace falta para Kinesis)" \
                          || echo "      AWS CLI ........... no instalada (solo hace falta para Kinesis)"

echo
[ "$falta" = 0 ] && echo "Todo listo. Siguiente: ./scripts/iniciar.sh" || echo "Entorno instalado, pero completa lo que dice FALTA."
