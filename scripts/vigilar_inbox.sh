#!/bin/bash
# vigilar_inbox.sh - Vigila inbox/ y, cuando llega un CSV nuevo, llama a actualizar_dataset.sh.
# Uso: ./scripts/vigilar_inbox.sh      (Ctrl+C para detener)
source "$(dirname "$0")/entorno.sh"
cd "$PROYECTO"
mkdir -p inbox/procesados inbox/fallidos
[ -f inbox/dataset_actual.txt ] || echo 2019 > inbox/dataset_actual.txt
exec 9>inbox/.vigilar.lock; flock -n 9 || { echo "Ya hay un vigilante corriendo"; exit 1; }
echo "Vigilando inbox/ (Ctrl+C para detener)"
while true; do
  for f in inbox/*.csv; do
    [ -e "$f" ] || continue
    s1=$(stat -c %s "$f"); sleep 10; s2=$(stat -c %s "$f")
    [ "$s1" = "$s2" ] || continue            # aun se esta copiando
    ETQ=$(cat inbox/dataset_actual.txt); NUEVA=$(basename "$f" .csv)
    echo "$(date '+%F %T') Detectado $f (reemplaza $ETQ)"
    if ./scripts/actualizar_dataset.sh "$f" "$ETQ" >> "$LOGS/vigilar.log" 2>&1; then
      echo "$NUEVA" > inbox/dataset_actual.txt; mv "$f" inbox/procesados/
      echo "$(date '+%F %T') OK: $NUEVA cargado"
    else
      mv "$f" inbox/fallidos/; echo "$(date '+%F %T') FALLO, revisa logs/vigilar.log"
    fi
  done
  sleep 15
done
