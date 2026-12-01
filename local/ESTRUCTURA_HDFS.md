# Estructura del data lake en HDFS

Raíz: `hdfs://100.117.197.117:9000/datalake` (variable `DATALAKE` en `scripts/entorno.sh`).

Este árbol está **reconstruido** a partir del código, de `docs/estado_proyecto_2026-11-16.txt` y de los logs
de la última corrida (16-nov-2026). Para ver el estado real en cualquier momento:

```bash
hdfs dfs -du -h $DATALAKE                       # tamaño por zona
hdfs dfs -ls -R $DATALAKE | grep -v /part-       # árbol completo sin los archivos part-*
./scripts/estado.sh                              # todo lo anterior + versiones -> logs/estado_proyecto.txt
```

## Árbol

```
/datalake
├── raw/                                   ZONA CRUDA: archivos tal como llegan (2.6 GB)
│   ├── flights/
│   │   └── flights_2019.csv               2.8 GB · 8,091,684 vuelos BTS 2019 (Combined_Flights)
│   ├── airports/
│   │   ├── airports.dat                   1.1 MB · OpenFlights (sin encabezado): coordenadas + zona horaria
│   │   └── airports_list.csv              8.6 KB · DOT airport_id -> nombre de estación de clima
│   └── weather/
│       └── airport_weather_2019.csv       5.2 MB · NOAA GHCN-D diario por estación (38,675 filas)
│
├── staging/                               ZONA INTERMEDIA (388 MB)                 [01_limpieza]
│   ├── flights_parquet/                   CSV crudo convertido a Parquet (se reutiliza; --reconvert lo rehace)
│   └── flights_flagged/                   vuelos sin duplicados + columna motivo_cuarentena
│
├── quarantine/                            REGISTROS INVÁLIDOS, con su motivo (2.8 KB = vacío)  [01_limpieza]
│   └── flights/
│
├── clean/                                 ZONA LIMPIA (153 MB)                      [01_limpieza]
│   └── flights/
│       ├── month=1/  part-*.snappy.parquet
│       ├── ...
│       └── month=12/
│
├── clean_enriched/                        LIMPIA + aeropuertos + UTC + clima (268 MB)  [02_enriquecimiento]
│   └── flights/
│       ├── month=1/ ... month=12/
│
├── reports/                               RESÚMENES PEQUEÑOS
│   ├── limpieza_resumen/                  CSV (1 archivo): paso, descripción, filas   [01_limpieza]
│   ├── enriquecimiento_resumen/           CSV (1 archivo): métrica, valor            [02_enriquecimiento]
│   └── agregados/                         JSON (1 archivo c/u) -> web/datos/*.jsonl   [03_agregados]
│       ├── aeropuertos/   aerolineas/   rutas/
│       ├── por_hora/      por_dia/      por_mes/
│       └── por_clima/     por_anio/
│
└── archive/                               RESPALDOS que deja actualizar_dataset.sh
    ├── 2019_20261116_173516/
    │   ├── flights_2019.csv.gz            (gzip verificado)
    │   ├── clean_enriched/
    │   └── agregados/
    └── prueba_100k_20261116_174040/
        ├── prueba_100k.csv.gz
        ├── clean_enriched/
        └── agregados/
```

## Flujo entre zonas

```
raw/flights ──01──► staging/flights_parquet ──► staging/flights_flagged ──┬─► quarantine/flights
                                                                         └─► clean/flights
raw/airports + raw/weather ──┐
clean/flights ───────────────┴──02──► clean_enriched/flights ──03──► reports/agregados ──► web/datos
```

## Notas

- **Zonas que el código menciona pero no existen:** `clean/vuelos` y `curated/` solo los escribiría
  `legacy/pipeline_configurable/pipeline.py`, que no se usa. No aparecen en el `du` del 16-nov.
- **`archive/` crece en cada actualización** (cada respaldo incluye el CSV comprimido + `clean_enriched`).
  Los dos respaldos actuales salieron de la prueba con `prueba_100k.csv`; el de `prueba_100k_*` se puede
  borrar con `hdfs dfs -rm -r $DATALAKE/archive/prueba_100k_*`.
- `actualizar_dataset.sh` no respalda `staging/` ni `clean/`: se regeneran con `--reconvert`.
- Todo lo demás se puede regenerar desde `raw/`. **Lo único que hay que conservar es `raw/`**
  (importante para EMR: solo `raw/` necesita subirse a S3).
