"""
enriquecimiento.py - Fase 2: une los vuelos limpios con aeropuertos y clima, y normaliza a UTC.

Entrada : {base}/clean/flights                    (salida de jobs/01_limpieza.py)
Fuentes : config/*.yaml                           (aeropuertos OpenFlights, airports_list, clima GHCN-D)
Salida  : {base}/clean_enriched/flights           (Parquet particionado por mes)

Pasos:
  1. Aeropuertos (IATA): coordenadas y zona horaria de origen y destino.
  2. UTC: sched_dep_utc = hora programada local -> UTC con la zona del aeropuerto de origen;
          sched_arr_utc = sched_dep_utc + duracion programada.
  3. Clima: estacion del aeropuerto de origen (con correcciones del YAML) + fecha del vuelo.
            Unidades ya convertidas a metricas por fuentes.py.
  4. Conciliacion: la union NO debe cambiar el numero de filas.

Uso:
  (desde la raiz del proyecto)
  spark-submit --py-files lib/fuentes.py jobs/02_enriquecimiento.py --base $DATALAKE \
      --config config 2>logs/spark.log | tee logs/enriquecimiento.txt
"""
import argparse
import os
import sys
import time

from pyspark.sql import SparkSession, functions as F

# fuentes.py vive en lib/. En YARN/EMR tambien se manda con --py-files lib/fuentes.py
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
from fuentes import cargar_config, leer_fuente  # noqa: E402


def banner(titulo):
    print(f"\n{'=' * 72}\n{titulo}\n{'=' * 72}", flush=True)


def log(msg):
    print(msg, flush=True)


def mapa_literal(dic, clave_entera=False):
    """Diccionario Python -> mapa literal de Spark (sin crear DataFrames desde listas locales)."""
    if not dic:
        return None
    args = []
    for k, v in dic.items():
        args += [F.lit(int(k) if clave_entera else str(k)), F.lit(str(v))]
    return F.create_map(*args)


def main(base, cfg_dir):
    spark = (SparkSession.builder.appName("enriquecimiento_vuelos")
             .config("spark.sql.session.timeZone", "UTC")          # parseo y UTC deterministas
             .config("spark.sql.ansi.enabled", "false")
             .config("spark.sql.legacy.timeParserPolicy", "CORRECTED")
             .config("spark.sql.shuffle.partitions", "24").getOrCreate())
    spark.sparkContext.setLogLevel("WARN")
    t_all = time.time()
    c_ap = cargar_config(f"{cfg_dir}/aeropuertos_openflights.yaml")
    c_dot = cargar_config(f"{cfg_dir}/aeropuertos_dot.yaml")
    c_clima = cargar_config(f"{cfg_dir}/clima_ghcnd.yaml")

    banner("PASO 1: Vuelos limpios")
    v = spark.read.parquet(f"{base}/clean/flights")
    for c in ("origin_airport_id", "origin_code", "dest_code", "flight_date", "crs_dep_time", "crs_elapsed_min"):
        if c not in v.columns:
            raise SystemExit(f"Falta la columna '{c}' en clean/flights. Vuelve a correr jobs/01_limpieza.py "
                             "(la version nueva lee config/vuelos_bts.yaml y agrega origin_airport_id).")
    n_in = v.count()
    log(f"Vuelos limpios: {n_in:,}")

    banner("PASO 2: Aeropuertos (coordenadas y zona horaria por IATA)")
    ap = leer_fuente(spark, c_ap, base, log)
    o = ap.select(F.col("iata_code").alias("origin_code"), F.col("timezone").alias("origin_tz"),
                  F.col("latitude").alias("origin_lat"), F.col("longitude").alias("origin_lon"))
    d = ap.select(F.col("iata_code").alias("dest_code"), F.col("timezone").alias("dest_tz"),
                  F.col("latitude").alias("dest_lat"), F.col("longitude").alias("dest_lon"))
    v = v.join(F.broadcast(o), "origin_code", "left").join(F.broadcast(d), "dest_code", "left")
    sin_tz = v.filter(F.col("origin_tz").isNull()).count()
    log(f"Vuelos con aeropuerto de origen SIN zona horaria: {sin_tz:,} ({sin_tz / n_in:.2%})")
    if sin_tz:
        log("  Origenes sin zona horaria (top 10):")
        v.filter(F.col("origin_tz").isNull()).groupBy("origin_code").count().orderBy(F.desc("count")).show(10)

    banner("PASO 3: Normalizacion a UTC")
    log("Por que: crs_dep_time es hora LOCAL del aeropuerto; sin UTC no se pueden comparar vuelos entre zonas\n"
        "ni unir con eventos en tiempo real.")
    hhmm = F.lpad(F.col("crs_dep_time").cast("int").cast("string"), 4, "0")
    local = F.to_timestamp(F.concat_ws(" ", F.date_format(F.to_date("flight_date"), "yyyy-MM-dd"), hhmm),
                           "yyyy-MM-dd HHmm")
    v = (v.withColumn("sched_dep_local", local)
          .withColumn("sched_dep_utc", F.to_utc_timestamp(F.col("sched_dep_local"), F.col("origin_tz")))
          .withColumn("sched_arr_utc",
                      (F.col("sched_dep_utc").cast("long") + F.col("crs_elapsed_min") * 60).cast("timestamp"))
          .drop("sched_dep_local"))
    n_utc = v.filter(F.col("sched_dep_utc").isNotNull()).count()
    log(f"Vuelos con sched_dep_utc calculado: {n_utc:,} ({n_utc / n_in:.2%})")

    banner("PASO 4: Clima diario por estacion del aeropuerto de origen")
    wx = leer_fuente(spark, c_clima, base, log)
    est = leer_fuente(spark, c_dot, base, log).select("airport_id", F.col("station_name").alias("est_lista"))
    cfg_est = c_clima.get("estaciones", {})
    m_id = mapa_literal(cfg_est.get("corregir_por_id_aeropuerto"), clave_entera=True)
    m_iata = mapa_literal(cfg_est.get("por_iata"))
    v = v.join(F.broadcast(est), v["origin_airport_id"].cast("int") == est["airport_id"], "left").drop("airport_id")
    partes = []
    if m_id is not None:
        partes.append(F.element_at(m_id, F.col("origin_airport_id").cast("int")))
    if m_iata is not None:
        partes.append(F.element_at(m_iata, F.col("origin_code")))
    partes.append(F.col("est_lista"))
    v = v.withColumn("weather_station", F.coalesce(*partes)).drop("est_lista")

    nombres_wx = {r[0] for r in wx.select("station_name").distinct().collect()}
    usadas = {r[0] for r in v.select("weather_station").distinct().collect() if r[0]}
    log(f"Estaciones asignadas a vuelos: {len(usadas)}   que NO existen en el archivo de clima: "
        f"{sorted(usadas - nombres_wx) if usadas - nombres_wx else 'ninguna'}")

    wsel = wx.select("station_name", "weather_date", "prcp_mm", "snow_mm", "snwd_mm", "tmax_c", "tmin_c", "awnd_kmh")
    wsel = (wsel.withColumnRenamed("station_name", "weather_station")
            .withColumnRenamed("weather_date", "flight_date_d"))
    v = v.withColumn("flight_date_d", F.to_date("flight_date")).join(
        F.broadcast(wsel), ["weather_station", "flight_date_d"], "left").drop("flight_date_d")

    banner("PASO 5: Conciliacion y cobertura")
    v = v.persist()
    n_out = v.count()
    log(f"Filas antes: {n_in:,}  despues: {n_out:,}  ->  " +
        ("CUADRA (las uniones no duplican ni pierden vuelos)" if n_in == n_out else f"NO CUADRA (dif {n_out - n_in:,})"))
    con_wx = v.filter(F.col("tmax_c").isNotNull() | F.col("prcp_mm").isNotNull()).count()
    log(f"Vuelos con clima asignado: {con_wx:,} ({con_wx / n_out:.2%})   sin clima: {n_out - con_wx:,}")
    log("Origenes con mas vuelos SIN clima (revisa si conviene agregarlos a estaciones.por_iata):")
    (v.filter(F.col("tmax_c").isNull() & F.col("prcp_mm").isNull())
      .groupBy("origin_code", "weather_station").count().orderBy(F.desc("count")).show(15, truncate=False))
    log("Aeropuertos que comparten estacion de clima (aproximacion; mencionalo como limitacion):")
    (v.filter(F.col("weather_station").isNotNull()).groupBy("weather_station")
      .agg(F.countDistinct("origin_code").alias("n_aeropuertos"))
      .filter("n_aeropuertos > 1").orderBy(F.desc("n_aeropuertos")).show(10, truncate=False))

    banner("PASO 6: Escritura de la zona enriquecida")
    out = f"{base}/clean_enriched/flights"
    v.write.mode("overwrite").partitionBy("month").parquet(out)
    log(f"Guardado en {out}")
    resumen = [("vuelos_in", n_in), ("vuelos_out", n_out), ("con_utc", n_utc), ("con_clima", con_wx)]
    from functools import reduce
    filas = [spark.range(1).select(F.lit(k).alias("metrica"), F.lit(int(x)).alias("valor")) for k, x in resumen]
    reduce(lambda a, b: a.unionByName(b), filas).coalesce(1).write.mode("overwrite") \
        .option("header", True).csv(f"{base}/reports/enriquecimiento_resumen")
    log(f"\nTIEMPO TOTAL: {time.time() - t_all:.0f} s")
    spark.stop()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--config", default="config")
    a = ap.parse_args()
    main(a.base, a.config)
