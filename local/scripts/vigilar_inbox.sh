#!/bin/bash
# vigilar_inbox.sh - Vigila local/inbox/ y, cuando llega un CSV nuevo, llama a actualizar_dataset.sh.
# Uso: ./local/scripts/vigilar_inbox.sh      (Ctrl+C para detener)
source "$(dirname "$0")/entorno.sh"
cd "$PROYECTO"
mkdir -p local/inbox/procesados local/inbox/fallidos
[ -f local/inbox/dataset_actual.txt ] || echo 2019 > local/inbox/dataset_actual.txt
exec 9>local/inbox/.vigilar.lock; flock -n 9 || { echo "Ya hay un vigilante corriendo"; exit 1; }
echo "Vigilando local/inbox/ (Ctrl+C para detener)"
while true; do
  for f in local/inbox/*.csv; do
    [ -e "$f" ] || continue
    s1=$(stat -c %s "$f"); sleep 10; s2=$(stat -c %s "$f")
    [ "$s1" = "$s2" ] || continue            # aun se esta copiando
    ETQ=$(cat local/inbox/dataset_actual.txt); NUEVA=$(basename "$f" .csv)
    echo "$(date '+%F %T') Detectado $f (reemplaza $ETQ)"
    if ./local/scripts/actualizar_dataset.sh "$f" "$ETQ" >> "$LOGS/vigilar.log" 2>&1; then
      echo "$NUEVA" > local/inbox/dataset_actual.txt; mv "$f" local/inbox/procesados/
      echo "$(date '+%F %T') OK: $NUEVA cargado"
    else
      mv "$f" local/inbox/fallidos/; echo "$(date '+%F %T') FALLO, revisa local/logs/vigilar.log"
    fi
  done
  sleep 15
done
