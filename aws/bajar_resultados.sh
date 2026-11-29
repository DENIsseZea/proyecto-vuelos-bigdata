#!/bin/bash
# bajar_resultados.sh - Descarga los agregados de S3 a web/datos/ para el dashboard.
set -eu
source "$(dirname "$0")/config.sh"
cd "$(dirname "$0")/.."
mkdir -p web/datos
for t in por_anio aeropuertos aerolineas por_hora por_mes por_dia rutas por_clima; do
  archivo=$(aws s3 ls $DATALAKE_S3/reports/agregados/$t/ | awk '{print $4}' | grep '^part-.*\.json$' | head -1)
  aws s3 cp --quiet $DATALAKE_S3/reports/agregados/$t/$archivo web/datos/$t.jsonl
  echo "  $t.jsonl: $(wc -l < web/datos/$t.jsonl) filas"
done
echo "Listo."
