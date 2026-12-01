#!/bin/bash
# ejecutar_pipeline.sh - Corre las 3 fases del pipeline y baja los agregados a la pagina web.
#
#   01_limpieza       raw/flights          -> staging/, quarantine/, clean/flights
#   02_enriquecimiento clean/flights       -> clean_enriched/flights   (aeropuertos, UTC, clima)
#   03_agregados      clean_enriched       -> reports/agregados/*      -> local/datos_dashboard/*.jsonl
#
# Uso:  ./local/scripts/ejecutar_pipeline.sh [--reconvert]
#   --reconvert  rehace la conversion CSV -> Parquet de staging (necesario si cambio el CSV crudo)
set -eu
source "$(dirname "$0")/entorno.sh"
cd "$PROYECTO"
H=$DATALAKE

echo "[1/4] Limpieza"
spark-submit jobs/01_limpieza.py --base "$H" "$@" 2>"$LOGS/spark.log" | tee "$LOGS/limpieza.txt"

echo "[2/4] Enriquecimiento"
spark-submit --py-files lib/fuentes.py jobs/02_enriquecimiento.py --base "$H" --config config \
  2>>"$LOGS/spark.log" | tee "$LOGS/enriquecimiento.txt"

echo "[3/4] Agregados"
spark-submit jobs/03_agregados.py --base "$H" 2>>"$LOGS/spark.log" | tee "$LOGS/agregados.txt"

echo "[4/4] Actualizando local/datos_dashboard"
mkdir -p local/datos_dashboard
for t in por_anio aeropuertos aerolineas por_hora por_mes por_dia rutas por_clima; do
  hdfs dfs -getmerge "$H/reports/agregados/$t" "local/datos_dashboard/$t.jsonl"
done
rm -f local/datos_dashboard/.*.crc     # getmerge deja archivos .crc locales que no sirven para nada
echo "Listo."
