#!/bin/bash
# preparar_entorno.sh - crea el venv, instala librerias y revisa que no falte nada (se corre una vez)
set -eu
cd "$(dirname "$0")/.."

if ! command -v python3 >/dev/null; then
  echo "ERROR: falta python3"
  exit 1
fi

echo "[1/3] Entorno virtual de Python (venv)"
if [ ! -d venv ]; then
  if ! python3 -m venv venv; then
    echo "ERROR: instala primero: sudo apt install python3-full python3-venv"
    exit 1
  fi
fi
venv/bin/pip install -q --upgrade pip
venv/bin/pip install -q -r api/requirements.txt -r streaming/requirements.txt
echo "  listo"

echo "[2/3] Backend (Node.js)"
if command -v npm >/dev/null; then
  (cd backend && npm install --silent)
  echo "  listo"
else
  echo "  AVISO: no hay Node.js/npm (se necesita version 18 o mas). Instalalo con nvm."
fi

echo "[3/3] Archivos que no estan en Git"
falta=0

if [ -f compartir/modelo/modelo.txt ] && [ -f compartir/airports.dat ]; then
  echo "  compartir/ ........ OK"
else
  echo "  compartir/ ........ FALTA: descomprime compartir_vuelos.zip en la raiz del repo"
  falta=1
fi

if [ -f .env ] && grep -q '^MONGO_URI=' .env; then
  echo "  .env .............. OK"
else
  echo "  .env .............. FALTA: crea el .env en la raiz (ver .env.example)"
  falta=1
fi

if [ -f .env ] && grep -q '^AIRLABS_API_KEY=.' .env; then
  echo "  AirLabs API ....... OK"
else
  echo "  AirLabs API ....... FALTA: agrega AIRLABS_API_KEY al .env"
  falta=1
fi

if command -v aws >/dev/null; then
  echo "  AWS CLI ........... OK (solo hace falta para Kinesis)"
else
  echo "  AWS CLI ........... no instalada (solo hace falta para Kinesis)"
fi

echo
if [ "$falta" = 0 ]; then
  echo "Todo listo. Siguiente: ./scripts/iniciar.sh"
else
  echo "Entorno instalado, pero completa lo que dice FALTA."
fi
