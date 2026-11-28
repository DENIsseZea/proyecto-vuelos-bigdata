# Plataforma Predictiva de Retrasos en Vuelos Comerciales

Sistema Big Data de extremo a extremo para el procesamiento histórico y en tiempo real de vuelos comerciales, predicción de retrasos ($\ge 15$ minutos) mediante LightGBM y visualización interactiva.

## Stack Tecnológico
* **Almacenamiento y ETL Cloud:** Amazon S3 + AWS Glue (`us-east-1`)
* **Procesamiento Batch (base local):** Apache Spark 3.5.3
* **Streaming en Tiempo Real:** Amazon Kinesis Data Streams
* **Machine Learning e Inferencia:** LightGBM servido vía FastAPI en Amazon EC2
* **Base de Datos de Consulta:** MongoDB Atlas (Clúster M0 - Base `vuelos`)
* **Backend y Dashboard:** Node.js + Express + Leaflet + Chart.js

## Estructura del Repositorio y Responsabilidades

```text
proyecto_vuelos/
├── aws/            # [Integrante 1] Scripts de S3, Kinesis y plantilla config.env
├── streaming/      # [Integrante 1] Productor y consumidor de Kinesis -> MongoDB (live_flights)
├── glue/           # [Integrante 2] Jobs ETL en AWS Glue y catálogo de datos
├── jobs/           # [Integrante 2] Jobs PySpark (01-03 base, 04-05 features y lookups)
├── config/         # Esquemas YAML de fuentes de datos (aeropuertos, clima)
├── lib/            # Utilidades compartidas de estandarización
├── modelo/         # [Integrante 3] Entrenamiento LightGBM, evaluación y batch scoring
├── api/            # [Integrante 3] API FastAPI de inferencia (/predict) en EC2
├── mongo/          # [Integrante 4] Esquemas, índices, scripts de carga y 5 consultas
├── backend/        # [Integrante 4] API REST en Express (Node.js) conectada a MongoDB Atlas
├── web/            # [Integrante 4] Dashboard interactivo (Histórico, Riesgo Predicho, En Vivo)
└── docs/           # Documentación técnica y arquitectura