#!/bin/bash
# entorno.sh - Variables comunes del proyecto. Lo cargan los demas scripts con:  source scripts/entorno.sh
#
# Es el UNICO lugar donde vive la ruta del data lake.
#   Cluster local (Hadoop/YARN):  hdfs://100.117.197.117:9000/datalake
#   AWS EMR (mas adelante):       s3://<tu-bucket>/datalake
# Se puede sobreescribir sin editar el archivo:  DATALAKE=s3://mi-bucket/datalake ./scripts/ejecutar_pipeline.sh

export DATALAKE="${DATALAKE:-hdfs://100.117.197.117:9000/datalake}"

# Raiz del proyecto (carpeta padre de scripts/), sin importar desde donde se llame
export PROYECTO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export LOGS="$PROYECTO/local/logs"
mkdir -p "$LOGS"
