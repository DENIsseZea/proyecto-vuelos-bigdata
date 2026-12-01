# Plataforma Predictiva de Retrasos en Vuelos Comerciales

Sistema Big Data que procesa los vuelos comerciales de EE. UU. de 2019 (~7.9 millones), los une con clima y
aeropuertos, entrena un modelo que predice **antes de la salida** si un vuelo llegará con **15 minutos o más
de retraso**, y muestra los resultados en un dashboard con mapa, predicciones y vuelos en tiempo real.

## Arquitectura

```
S3 raw/ ──► EMR (Spark): 01 limpieza → 02 enriquecimiento → 03 agregados ──► S3 clean_enriched/, reports/
                                     │
                           Glue Data Catalog + Athena (SQL)
                                     │
            EMR: 04 modelo LightGBM ──► S3 models/, predictions/
                                     │
            EMR: 05 carga a MongoDB ──► MongoDB Atlas (base "Vuelos")
                                                     │
                       Backend Express (puerto 3000) ──► Dashboard (web/)
                                                     │
Kinesis (vuelos simulados) ──► consumidor ──► API de predicción (puerto 8000) ──► MongoDB tiempo_real
AirLabs (/api/v9/flights) ──► Backend Express ──► pestaña Vuelos activos (posiciones globales)
```

## Stack

| Parte | Tecnología |
|---|---|
| Almacenamiento (data lake) | Amazon S3 |
| Procesamiento | Apache Spark en Amazon EMR |
| Catálogo y consultas SQL | AWS Glue Data Catalog + Amazon Athena |
| Modelo | LightGBM (Python) |
| Base de consulta | MongoDB Atlas, base `Vuelos` |
| Tiempo real | Amazon Kinesis Data Streams |
| API de predicción | FastAPI |
| Backend | Node.js + Express |
| Dashboard | HTML + Bootstrap + Apache ECharts + Leaflet |

## Estructura

```text
aws/         Scripts para correr el pipeline en AWS (config.sh, levantar.sh, bootstrap.sh)
jobs/        Pipeline: 01_limpieza, 02_enriquecimiento, 03_agregados, 04_modelo, 05_cargar_mongo
lib/         fuentes.py (fuentes definidas por YAML) y caracteristicas.py (variables del modelo)
config/      YAML de cada fuente de datos
api/         API de predicción (FastAPI)
backend/     Backend Express: consulta MongoDB, sirve el dashboard y hace de puente a la API
streaming/   Kinesis: stream.sh, productor.py, consumidor.py
web/         Dashboard
  ├── index.html
  ├── css/estilos.css
  └── js/  api.js (llamadas al backend) · graficas.js (gráficas y formatos) · main.js (arranque)
      └── vistas/  resumen · mapa · modelo · predicciones · tiempo-real · vuelos-activos · consulta
scripts/     preparar_entorno.sh · iniciar.sh · simular.sh
docs/        Guía de ejecución
local/       Versión anterior con Hadoop local (respaldo)
```

No se suben a Git: `.env`, `compartir/`, `venv/`, `node_modules/`, datos y logs.

## Uso rápido

```bash
./scripts/preparar_entorno.sh   # una sola vez
./scripts/iniciar.sh            # API + backend + dashboard → http://localhost:3000
./scripts/simular.sh 30         # (otra terminal, con AWS) 30 vuelos en tiempo real
```

La guía completa está en [`docs/COMO_EJECUTAR.md`](docs/COMO_EJECUTAR.md).

## Pipeline en AWS

```bash
./aws/levantar.sh            # todo: 01 → 02 → 03 → 04 → 05
./aws/levantar.sh pipeline   # solo 01, 02, 03
./aws/levantar.sh modelo     # solo 04 (entrenar el modelo)
./aws/levantar.sh mongo      # solo 05 (cargar a MongoDB)
```

Cada clúster se apaga solo al terminar. Para usar otra cuenta, cambiar el nombre del bucket en `aws/config.sh`
y subir los 4 archivos crudos a `datalake/raw/`.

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
| `GET /api/agregados?tipo=...` | Resúmenes de 2019 para el mapa y las gráficas |
| `GET /api/hora-dia` | % de retraso por hora de salida y día de la semana (mapa de calor) |
| `GET /api/modelo` | Métricas e importancia del modelo |
| `GET /api/predicciones?aerolinea=&origen=&destino=&fecha=&riesgo=&limite=` | Vuelos filtrados |
| `GET /api/tiempo-real?limite=50` | Últimos vuelos de Kinesis |
| `GET /api/vuelos-activos?flight_iata=&airline_iata=&dep_iata=&arr_iata=` | Vuelos globales en vivo de AirLabs; la clave se lee desde `AIRLABS_API_KEY` en `.env` |
| `GET /api/aerolineas`, `/api/aeropuertos`, `/api/rutas`, `/api/riesgo-por-dia` | Consultas de ejemplo sobre las predicciones (ver `backend/consultas.md`) |
| `POST /api/predecir` | Puente a la API de predicción |

## API de predicción (puerto 8000)

`POST /predecir`

```json
{"airline_code":"DL","origin_code":"ATL","dest_code":"JFK","flight_date":"2019-12-20",
 "crs_dep_time":1800,"crs_elapsed_min":135,"flight_number":1234,
 "clima":{"prcp_mm":12.0,"snow_mm":0,"snwd_mm":0,"tmax_c":8.5,"tmin_c":2.1,"awnd_kmh":18.0}}
```

Respuesta: `{"prob_retraso": 0.64, "pred_retraso": 1, "nivel_riesgo": "alto"}`

`clima`, `crs_elapsed_min`, `distance_km` y `flight_number` son opcionales.
Niveles: bajo ≤ 0.33 < medio ≤ 0.66 < alto. `pred_retraso` = 1 si la probabilidad ≥ 0.49.
El evento de Kinesis usa este mismo formato.

## Modelo

- **LightGBM.** Entrenamiento: ene–sep 2019 · validación: oct · prueba: nov–dic.
- Solo usa datos conocidos antes del despegue: aerolínea, aeropuertos, fecha, hora, distancia,
  coordenadas y clima del día (lluvia, nieve, temperatura y viento).
- Resultados en prueba: AUC 0.665 · recall 0.495 · precisión 0.284 · F1 0.361
  (línea base "siempre a tiempo": recall 0, F1 0).
- Variables más importantes: aeropuerto de origen, aeropuerto de destino, hora de salida y lluvia.
