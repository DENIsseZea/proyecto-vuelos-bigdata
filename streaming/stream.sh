#!/bin/bash

set -eu
source "$(dirname "$0")/../aws/config.sh"     #us-east-1)
STREAM="${STREAM:-vuelos-stream}"

case "${1:-}" in
  crear)
    aws kinesis create-stream --stream-name "$STREAM" --shard-count 1
    echo "Esperando a que el stream quede activo..."
    aws kinesis wait stream-exists --stream-name "$STREAM"
    echo "Stream '$STREAM' listo. Recuerda borrarlo al terminar: ./streaming/stream.sh borrar"
    ;;
  estado)
    aws kinesis describe-stream-summary --stream-name "$STREAM" \
      --query "StreamDescriptionSummary.[StreamName,StreamStatus,OpenShardCount]" --output table
    ;;
  borrar)
    aws kinesis delete-stream --stream-name "$STREAM" --enforce-consumer-deletion
    echo "Stream '$STREAM' borrado."
    ;;
  *)
    echo "Usa: crear | estado | borrar"; exit 1 ;;
esac
