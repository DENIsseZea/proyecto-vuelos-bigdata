#!/bin/bash
# actualizar_dataset.sh - Reemplaza el CSV de vuelos en raw/, archivando el anterior, y vuelve a correr todo.
# Uso: ./local/scripts/actualizar_dataset.sh /ruta/NUEVO.csv ETIQUETA_DEL_DATASET_ACTUAL   (ej. 2019)
set -eu
NUEVO="$(realpath "$1")"; ETQ="$2"     # ruta absoluta ANTES de cambiar de carpeta
source "$(dirname "$0")/entorno.sh"
cd "$PROYECTO"
H=$DATALAKE
ARC=$H/archive/${ETQ}_$(date +%Y%m%d_%H%M%S)
t0=$(date +%s)

echo "[1/4] Validando archivo nuevo"
[ -f "$NUEVO" ] || { echo "No existe $NUEVO"; exit 1; }
ACTUALES=$(hdfs dfs -ls $H/raw/flights/ | awk '{print $NF}' | grep '\.csv$')
[ -n "$ACTUALES" ] || { echo "No hay CSV actual en raw/flights"; exit 1; }
PRIMERO=$(echo "$ACTUALES" | head -1)
diff <(hdfs dfs -cat "$PRIMERO" | head -1 | tr -d '\r') <(head -1 "$NUEVO" | tr -d '\r') >/dev/null \
  || { echo "Los encabezados no coinciden: no se modifico nada"; exit 1; }

echo "[2/4] Archivando el dataset actual en $ARC"
hdfs dfs -mkdir -p $ARC
for f in $ACTUALES; do
  b=$(basename $f)
  hdfs dfs -cat $f | gzip -1 | hdfs dfs -put - $ARC/$b.gz
  hdfs dfs -cat $ARC/$b.gz | gzip -t          # si el .gz esta danado, el script se detiene aqui
  echo "   $b respaldado y verificado"
done
hdfs dfs -mv $H/clean_enriched $ARC/clean_enriched || true
hdfs dfs -mv $H/reports/agregados $ARC/agregados || true

echo "[3/4] Reemplazando el crudo"
for f in $ACTUALES; do hdfs dfs -rm $f; done
hdfs dfs -put "$NUEVO" $H/raw/flights/

echo "[4/4] Pipeline completo"
./local/scripts/ejecutar_pipeline.sh --reconvert

echo "$(date '+%F %T') | retirado: $ETQ -> $ARC | nuevo: $(basename $NUEVO) | $(( $(date +%s) - t0 )) s" \
  | tee -a "$LOGS/actualizaciones.log"
