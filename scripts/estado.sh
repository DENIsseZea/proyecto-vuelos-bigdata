#!/bin/bash
H=hdfs://100.117.197.117:9000/datalake
cd ~/proyecto
{
echo "##### FECHA"; date
echo "##### PROCESOS"; jps
echo "##### VERSIONES"; python3 --version 2>&1; java -version 2>&1 | head -1
spark-submit --version 2>&1 | grep -i "version\|scala" | head -2
echo "##### SPARK MASTER (¿YARN o local?)"
grep -v "^#" /usr/local/spark/conf/spark-defaults.conf 2>/dev/null | grep -v "^$"
echo "SPARK_HOME=$SPARK_HOME  HADOOP_CONF_DIR=$HADOOP_CONF_DIR"
echo "##### HDFS: NODOS Y ESPACIO"; hdfs dfsadmin -report 2>/dev/null | grep -E "Live datanodes|Configured Capacity|DFS Used:|Replicated"
echo "##### HDFS: TAMAÑO POR ZONA"; hdfs dfs -du -h $H 2>/dev/null
echo "##### HDFS: ARCHIVOS RAW"; hdfs dfs -ls -R $H/raw 2>/dev/null
echo "##### LOCAL: ARCHIVOS"; ls -la ~/proyecto
echo "##### LOCAL: config"; ls -laR config
echo "##### LOCAL: jobs y salidas"; ls -la jobs salidas
echo "##### general.yaml"; cat config/general.yaml
echo "##### pipeline_batch.py (primeras 60 líneas)"; head -60 pipeline_batch.py
echo "##### Líneas de código"; wc -l *.py
echo "##### HERRAMIENTAS INSTALADAS"
for c in mongod mongosh docker node npm aws git; do printf "%-8s" $c; which $c || echo "NO"; done
pip list 2>/dev/null | grep -iE "pyspark|pymongo|boto3|scikit|xgboost|lightgbm|mlflow|fastapi|pyyaml"
echo "##### GIT"; git status -s 2>&1 | head
} > estado_proyecto.txt 2>&1
echo "Listo: ~/proyecto/estado_proyecto.txt"
