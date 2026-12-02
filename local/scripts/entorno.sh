#!/bin/bash
# entorno.sh - variables de la version local; los demas scripts lo cargan con: source local/scripts/entorno.sh

export DATALAKE="${DATALAKE:-hdfs://localhost:9000/datalake}"

# Raiz del proyecto (carpeta padre de scripts/), sin importar desde donde se llame
export PROYECTO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export LOGS="$PROYECTO/local/logs"
mkdir -p "$LOGS"
