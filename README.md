# Plataforma Predictiva de Retrasos en Vuelos Comerciales

Sistema Big Data que procesa los vuelos de EE. UU. de 2019 (~7.9 millones), los une con clima y
aeropuertos, entrena un modelo que predice si un vuelo llegará con **15 minutos o más de retraso**
y muestra los resultados en un dashboard.

## Arquitectura

```
S3 raw/ ──► EMR (Spark) ──► S3 clean_enriched/ ──► EMR: modelo LightGBM ──► S3 models/, predictions/
                                   │                                              │
                          Glue Catalog + Athena                          EMR: carga a MongoDB Atlas
                                                                                  │
Kinesis (vuelos en vivo) ──► consumidor ──► API de predicción ──► MongoDB ◄── Backend Express ◄── Dashboard
```

## Stack

| Parte | Tecnología |
|---|---|
| Almacenamiento (data lake) | Amazon S3 (`us-east-1`) |
| Procesamiento | Apache Spark en Amazon EMR (`emr-7.14.0`) |
| Catálogo y consultas SQL | AWS Glue Data Catalog + Amazon Athena |
| Modelo | LightGBM (Python) |
| Base de consulta | MongoDB Atlas M0, base **`Vuelos`** |
| Backend | Node.js + Express (puerto 3000) |
| API de predicción | FastAPI (puerto 8000) |
| Tiempo real | Amazon Kinesis Data Streams |
| Dashboard | HTML + Chart.js + Leaflet |

## Estructura del repositorio

```text
aws/         Scripts para levantar todo en AWS (config.sh, levantar.sh, bootstrap.sh, bajar_resultados.sh)
jobs/        Pipeline: 01_limpieza, 02_enriquecimiento, 03_agregados, 04_modelo, 05_cargar_mongo
lib/         fuentes.py (lectura de fuentes por YAML), caracteristicas.py (variables del modelo)
config/      YAML de cada fuente de datos
mongo/       cargar.py (carga a MongoDB desde una copia local)
backend/     Backend Express: endpoints que consultan MongoDB
api/         API de predicción (FastAPI)
streaming/   Productor y consumidor de Kinesis
glue/        Scripts de Glue / Athena
web/         Dashboard
scripts/     Versión local del pipeline (Hadoop/Spark en una máquina)
docs/        Documentación
```

No se suben a Git: `.env`, `compartir/`, `venv/`, `node_modules/`, datos y logs.

## Archivo `.env` (raíz del repo, no se sube)

```
MONGO_URI=mongodb+srv://USUARIO:CONTRASEÑA@...
MONGO_DB=Vuelos
```

## Cómo correr cada parte

### Pipeline en AWS
Requiere credenciales de AWS Academy en `~/.aws/credentials` y los datos crudos en `s3://<bucket>/datalake/raw/`.

```bash
./aws/levantar.sh            # todo: 01 → 02 → 03 → 04 → 05
./aws/levantar.sh pipeline   # solo 01, 02, 03
./aws/levantar.sh modelo     # solo 04 (entrenar el modelo)
./aws/levantar.sh mongo      # solo 05 (cargar a MongoDB)
```

El clúster se apaga solo al terminar. Para usar otra cuenta, cambiar el nombre del bucket en `aws/config.sh`.

### Backend
```bash
cd backend && npm install && node server.js      # http://localhost:3000
```

### Dashboard
```bash
cd web && python3 -m http.server 8080            # http://localhost:8080
```

## MongoDB (base `Vuelos`)

| Colección | Contenido |
|---|---|
| `predicciones` | 1,319,684 vuelos de nov–dic 2019 con `prob_retraso`, `pred_retraso` y `nivel_riesgo` |
| `agregados` | Resúmenes de 2019; el campo `tipo` indica cuál (`aeropuertos`, `rutas`, `aerolineas`, `por_hora`, `por_mes`, `por_dia`, `por_clima`, `por_anio`) |
| `modelo` | Métricas, umbral, matriz de confusión e importancia de variables |
| `tiempo_real` | Vuelos que llegan por Kinesis, con `recibido_en` y `latencia_ms` |

## Endpoints del backend (puerto 3000)

Todas las respuestas tienen la forma `{ "ms": ..., "datos": ... }`.

| Endpoint | Qué regresa |
|---|---|
| `GET /api/modelo` | Métricas e importancia del modelo |
| `GET /api/aerolineas` | Riesgo por aerolínea |
| `GET /api/aeropuertos` | Riesgo por aeropuerto de origen, con coordenadas |
| `GET /api/rutas?limite=20` | Rutas más riesgosas |
| `GET /api/riesgo-por-dia` | Riesgo por día (nov–dic) |
| `GET /api/predicciones?aerolinea=&origen=&destino=&fecha=&riesgo=&limite=` | Vuelos filtrados |
| `GET /api/tiempo-real?limite=50` | Últimos vuelos de Kinesis |

## API de predicción (puerto 8000)

`POST /predecir`
```json
{"airline_code":"DL","origin_code":"ATL","dest_code":"JFK","flight_date":"2019-12-20",
 "crs_dep_time":1800,"crs_elapsed_min":135,"flight_number":1234,
 "clima":{"prcp_mm":12.0,"snow_mm":0,"snwd_mm":0,"tmax_c":8.5,"tmin_c":2.1,"awnd_kmh":18.0}}
```
Respuesta: `{"prob_retraso": 0.64, "pred_retraso": 1, "nivel_riesgo": "alto"}`

`clima` es opcional. Niveles: bajo ≤ 0.33 < medio ≤ 0.66 < alto. `pred_retraso` = 1 si la probabilidad ≥ 0.49.
El evento de Kinesis usa este mismo formato.

## Modelo

- LightGBM. Entrenamiento: ene–sep 2019 · validación: oct · prueba: nov–dic.
- Solo usa datos conocidos antes del despegue: aerolínea, origen, destino, fecha, hora, distancia,
  coordenadas y clima del día.
- Resultados en prueba: AUC 0.665 · recall 0.495 · precisión 0.284 · F1 0.361
  (línea base "siempre a tiempo": recall 0, F1 0).

## Estado

| Parte | Estado |
|---|---|
| S3 + EMR (01–03) | ✅ |
| Modelo LightGBM (04) | ✅ |
| Carga a MongoDB (05) | ✅ |
| Glue Catalog + Athena | ✅ |
| Backend Express | ✅ |
| API de predicción | En proceso |
| Kinesis | En proceso |
| Dashboard y mapa | En proceso |
