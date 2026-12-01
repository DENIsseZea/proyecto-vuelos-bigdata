# Versión local (Hadoop): versión anterior a AWS

Antes de migrar a AWS, el pipeline corría en un clúster Hadoop de un nodo (HDFS + YARN + Spark 3.5).
Se conserva como plan de respaldo por si no hay saldo en AWS, y como evidencia de la migración.

Los jobs son los mismos de `jobs/`; solo cambia dónde se guardan los datos (HDFS en lugar de S3).

| Archivo | Qué hace |
|---|---|
| `scripts/entorno.sh` | Ruta del data lake en HDFS (`DATALAKE`) |
| `scripts/ejecutar_pipeline.sh` | Corre 01 → 02 → 03 contra HDFS y baja los agregados a `local/datos_dashboard/` |
| `scripts/actualizar_dataset.sh` | Reemplaza el CSV de vuelos (archivando el anterior) y vuelve a correr todo |
| `scripts/vigilar_inbox.sh` | Si llega un CSV nuevo a `local/inbox/`, llama a `actualizar_dataset.sh` |
| `scripts/estado.sh` | Diagnóstico de la máquina original |
| `ESTRUCTURA_HDFS.md` | Zonas del data lake en HDFS |

Uso, desde la raíz del repo y con HDFS encendido:

````bash
./local/scripts/ejecutar_pipeline.sh
````

Tiempos en local: limpieza 154 s, enriquecimiento 99 s. En EMR: 128 s y 132 s.
