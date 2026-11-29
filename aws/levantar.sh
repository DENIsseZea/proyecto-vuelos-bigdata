#!/bin/bash
# levantar.sh - sube el codigo, crea el cluster EMR, corre los steps y se apaga solo.
#   ./aws/levantar.sh            todo (01, 02, 03, 04, 05)
#   ./aws/levantar.sh pipeline   solo 01, 02, 03
#   ./aws/levantar.sh modelo     solo 04 (1 nodo)
#   ./aws/levantar.sh mongo      solo 05 (1 nodo)
set -eu
MODO="${1:-todo}"
source "$(dirname "$0")/config.sh"
cd "$(dirname "$0")/.."

echo "Subiendo codigo..."
aws s3 sync jobs   $CODE_S3/jobs   --delete --exclude "__pycache__/*"
aws s3 sync lib    $CODE_S3/lib    --delete --exclude "__pycache__/*"
aws s3 sync config $CODE_S3/config --delete
aws s3 cp aws/bootstrap.sh $CODE_S3/bootstrap.sh

# la conexion a MongoDB va como archivo privado en el bucket, no en el codigo
if [ -f .env ]; then
  aws s3 cp .env $S3/secrets/mongo.env --only-show-errors
elif [ "$MODO" = "todo" ] || [ "$MODO" = "mongo" ]; then
  echo "Falta el archivo .env con MONGO_URI"; exit 1
fi

P=/home/hadoop/proyecto
PY=/home/hadoop/venv/bin/python
S01='{"Type":"Spark","Name":"01_limpieza","ActionOnFailure":"TERMINATE_CLUSTER","Args":["'$P'/jobs/01_limpieza.py","--base","'$DATALAKE_S3'"]}'
S02='{"Type":"Spark","Name":"02_enriquecimiento","ActionOnFailure":"TERMINATE_CLUSTER","Args":["--py-files","'$P'/lib/fuentes.py","'$P'/jobs/02_enriquecimiento.py","--base","'$DATALAKE_S3'","--config","'$P'/config"]}'
S03='{"Type":"Spark","Name":"03_agregados","ActionOnFailure":"TERMINATE_CLUSTER","Args":["'$P'/jobs/03_agregados.py","--base","'$DATALAKE_S3'"]}'
S04='{"Type":"CUSTOM_JAR","Name":"04_modelo","ActionOnFailure":"TERMINATE_CLUSTER","Jar":"command-runner.jar","Args":["'$PY'","'$P'/jobs/04_modelo.py","--base","'$DATALAKE_S3'"]}'
S05='{"Type":"CUSTOM_JAR","Name":"05_cargar_mongo","ActionOnFailure":"TERMINATE_CLUSTER","Jar":"command-runner.jar","Args":["'$PY'","'$P'/jobs/05_cargar_mongo.py","--base","'$DATALAKE_S3'","--env","'$S3'/secrets/mongo.env"]}'

case "$MODO" in
  todo)     STEPS="[$S01,$S02,$S03,$S04,$S05]"; NODOS=3 ;;
  pipeline) STEPS="[$S01,$S02,$S03]";           NODOS=3 ;;
  modelo)   STEPS="[$S04]";                     NODOS=1 ;;
  mongo)    STEPS="[$S05]";                     NODOS=1 ;;
  *) echo "Usa: todo | pipeline | modelo | mongo"; exit 1 ;;
esac
echo "$STEPS" > /tmp/steps.json

echo "Creando cluster ($MODO, $NODOS nodos)..."
aws emr create-cluster \
  --name "vuelos-$MODO" \
  --release-label emr-7.14.0 \
  --applications Name=Spark \
  --instance-type m5.xlarge --instance-count $NODOS \
  --service-role EMR_DefaultRole \
  --ec2-attributes InstanceProfile=EMR_EC2_DefaultRole \
  --log-uri $LOGS_S3/ \
  --bootstrap-actions Path=$CODE_S3/bootstrap.sh,Args=[$CODE_S3/] \
  --steps file:///tmp/steps.json \
  --auto-terminate \
  --query ClusterId --output text
