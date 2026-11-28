"""
01_limpieza.py (antes limpieza_didactica.py) - Limpieza paso a paso del CSV de vuelos (BTS 2019) con Spark.

Cada paso imprime: que se hace, por que, y cuantas filas se afectan.
Al final concilia: crudas = duplicadas + cuarentena + limpias (debe cuadrar al 100%).

Uso:
  (desde la raiz del proyecto)
  spark-submit jobs/01_limpieza.py --base $DATALAKE 2>logs/spark.log | tee logs/limpieza.txt
Opciones:
  --reconvert   rehace la conversion CSV -> Parquet aunque ya exista
"""
import argparse
import time
from functools import reduce
from pyspark.sql import SparkSession, functions as F

# Columnas que usamos (original -> canonico). El resto se descarta de forma temprana.
COLS = {
    "FlightDate": "flight_date", "Year": "year", "Quarter": "quarter", "Month": "month",
    "DayofMonth": "day_of_month", "DayOfWeek": "day_of_week",
    "Airline": "airline_name",
    "IATA_Code_Marketing_Airline": "marketing_airline",
    "IATA_Code_Operating_Airline": "airline_code",
    "Flight_Number_Operating_Airline": "flight_number",
    "Origin": "origin_code", "Dest": "dest_code",
    "OriginAirportID": "origin_airport_id", "DestAirportID": "dest_airport_id",
    "OriginState": "origin_state", "DestState": "dest_state",
    "CRSDepTime": "crs_dep_time", "CRSArrTime": "crs_arr_time",
    "CRSElapsedTime": "crs_elapsed_min", "DepTimeBlk": "dep_time_blk",
    "Distance": "distance_mi", "DistanceGroup": "distance_group",
    "Cancelled": "cancelled", "Diverted": "diverted",
    "DepDelayMinutes": "dep_delay_min", "ArrDelayMinutes": "arr_delay_min",
    "ArrDel15": "arr_del15_original",
}

RESUMEN = []  # (paso, descripcion, filas) para el reporte final


def banner(n, titulo):
    print(f"\n{'=' * 72}\nPASO {n}: {titulo}\n{'=' * 72}", flush=True)


def log(msg):
    print(msg, flush=True)


def anotar(n, desc, filas):
    RESUMEN.append((n, desc, int(filas)))


def existe(spark, path):
    jvm = spark._jvm
    p = jvm.org.apache.hadoop.fs.Path(path)
    return p.getFileSystem(spark._jsc.hadoopConfiguration()).exists(p)


def main(base, reconvert):
    spark = (SparkSession.builder.appName("limpieza_didactica_vuelos")
             .config("spark.sql.shuffle.partitions", "24").getOrCreate())
    spark.sparkContext.setLogLevel("WARN")
    t_all = time.time()

    raw_csv = f"{base}/raw/flights"
    stage = f"{base}/staging/flights_parquet"
    flagged_path = f"{base}/staging/flights_flagged"
    clean_path = f"{base}/clean/flights"
    quar_path = f"{base}/quarantine/flights"

    # ------------------------------------------------------------------ 0
    banner(0, "CSV -> Parquet (zona staging)")
    log("Por que: el CSV es texto, pesado y obliga a leer TODAS las columnas. Parquet es\n"
        "columnar y comprimido: las siguientes lecturas son mucho mas rapidas.")
    if reconvert or not existe(spark, stage):
        t = time.time()
        raw = spark.read.option("header", True).option("inferSchema", True).csv(raw_csv)
        raw.write.mode("overwrite").parquet(stage)
        log(f"Convertido en {time.time() - t:.0f} s. Compara tamanos con: hdfs dfs -du -h {base}")
    else:
        log("staging ya existe: se reutiliza (usa --reconvert para rehacerlo).")

    df = spark.read.parquet(stage).select(*[F.col(o).alias(n) for o, n in COLS.items()])
    total = df.count()
    log(f"Filas crudas: {total:,}  (referencia: lineas del CSV - 1 encabezado)")
    anotar(0, "Filas crudas", total)

    # ------------------------------------------------------------------ 1
    banner(1, "Perfil de nulos y estados (una sola pasada)")
    log("Por que: antes de borrar nada hay que entender POR QUE faltan los datos.")
    exprs = [F.sum(F.col(c).isNull().cast("int")).alias(c) for c in df.columns]
    exprs += [F.sum(F.col("cancelled").cast("int")).alias("_cancelados"),
              F.sum(F.col("diverted").cast("int")).alias("_desviados")]
    perfil = df.agg(*exprs).first().asDict()
    n_can, n_div = perfil.pop("_cancelados") or 0, perfil.pop("_desviados") or 0
    log(f"Cancelados: {n_can:,} ({n_can / total:.2%})   Desviados: {n_div:,} ({n_div / total:.2%})")
    log("Columnas con nulos:")
    for c, v in perfil.items():
        if v:
            log(f"  {c:<22} {v:>10,}  ({v / total:.2%})")
    log("Lectura: los nulos en dep/arr_delay_min suelen coincidir con cancelados/desviados.\n"
        "No son 'basura': son vuelos que no tienen retraso medible. Se MARCAN, no se borran.")
    anotar(1, "Cancelados", n_can)
    anotar(1, "Desviados", n_div)

    # ------------------------------------------------------------------ 2
    banner(2, "Duplicados")
    KEY = ["flight_date", "airline_code", "flight_number", "origin_code", "dest_code", "crs_dep_time"]
    log(f"Llave de unicidad de un vuelo: {KEY}")
    dedup = df.dropDuplicates(KEY)
    n_dedup = dedup.count()
    n_dups = total - n_dedup
    log(f"Filas duplicadas eliminadas: {n_dups:,}")
    if n_dups:
        log("Ejemplos de llaves repetidas (revisa que no sean vuelos legitimos distintos):")
        df.groupBy(KEY).count().filter("count > 1").show(5, truncate=False)
    anotar(2, "Duplicados eliminados", n_dups)

    # ------------------------------------------------------------------ 3
    banner(3, "Validacion y cuarentena")
    log("Por que: los registros imposibles no se borran en silencio; se apartan con su MOTIVO\n"
        "para poder auditarlos.")
    motivo = (
        F.when(F.col("flight_date").isNull(), "sin_fecha")
        .when(F.col("origin_code").isNull() | F.col("dest_code").isNull(), "sin_origen_o_destino")
        .when(F.col("airline_code").isNull(), "sin_aerolinea")
        .when(F.col("cancelled").isNull() | F.col("diverted").isNull(), "sin_estado_cancelacion")
        .when(F.col("origin_code") == F.col("dest_code"), "origen_igual_destino")
        .when(F.col("distance_mi").isNull() | (F.col("distance_mi") <= 0), "distancia_invalida")
        .when(F.col("crs_dep_time").isNull() | (F.col("crs_dep_time") < 0) | (F.col("crs_dep_time") > 2359),
              "hora_programada_invalida")
        .when(~F.col("cancelled") & ~F.col("diverted") & F.col("arr_delay_min").isNull(),
              "operado_sin_retraso_llegada")
    )
    # Se materializa una vez a disco para no repetir el shuffle de duplicados.
    dedup.withColumn("motivo_cuarentena", motivo).write.mode("overwrite").parquet(flagged_path)
    fl = spark.read.parquet(flagged_path)
    q = fl.filter("motivo_cuarentena IS NOT NULL")
    q.write.mode("overwrite").parquet(quar_path)
    motivos = q.groupBy("motivo_cuarentena").count().orderBy(F.desc("count")).collect()
    n_q = sum(r["count"] for r in motivos)
    log(f"Registros en cuarentena: {n_q:,}")
    for r in motivos:
        log(f"  {r['motivo_cuarentena']:<32} {r['count']:>10,}")
        anotar(3, f"Cuarentena: {r['motivo_cuarentena']}", r["count"])
    good = fl.filter("motivo_cuarentena IS NULL").drop("motivo_cuarentena")

    # ------------------------------------------------------------------ 4
    banner(4, "Variable objetivo y caracteristicas derivadas")
    log("Objetivo: is_delayed_15 = 1 si el vuelo llego con >= 15 min de retraso, 0 si no.\n"
        "Cancelados y desviados NO tienen retraso de llegada comparable: objetivo = NULL\n"
        "(se conservan para analisis, pero no se usan para entrenar).")
    feat = (good
            .withColumn("distance_km", F.round(F.col("distance_mi") * 1.609344, 1))
            .withColumn("dep_hour", (F.floor(F.col("crs_dep_time") / 100) % 24).cast("int"))
            .withColumn("route", F.concat_ws("-", "origin_code", "dest_code"))
            .withColumn("is_weekend", F.col("day_of_week").isin(6, 7).cast("int"))
            .withColumn("is_delayed_15",
                        F.when(F.col("cancelled") | F.col("diverted"), F.lit(None).cast("int"))
                        .otherwise((F.col("arr_delay_min") >= 15).cast("int")))
            .drop("distance_mi"))
    log("Derivadas: distance_km (millas -> km), dep_hour, route, is_weekend, is_delayed_15")

    # ------------------------------------------------------------------ 5
    banner(5, "Consistencia de la etiqueta y atipicos")
    st = feat.agg(
        F.count("*").alias("n"),
        F.sum(F.col("is_delayed_15").isNotNull().cast("int")).alias("modelables"),
        F.sum(F.col("is_delayed_15")).alias("retrasados"),
        F.sum((F.col("is_delayed_15").isNotNull() & F.col("arr_del15_original").isNotNull()
               & (F.col("is_delayed_15") != F.col("arr_del15_original").cast("int"))).cast("int")).alias("mismatch"),
        F.sum((F.col("arr_delay_min") > 1440).cast("int")).alias("mayor_24h"),
        F.max("arr_delay_min").alias("max_retraso"),
    ).first()
    log(f"Etiqueta propia vs columna ArrDel15 original: {st['mismatch'] or 0:,} diferencias (idealmente 0)")
    log(f"Retrasos > 24 h: {st['mayor_24h'] or 0:,}   Retraso maximo: {st['max_retraso']} min")
    qs = feat.filter("is_delayed_15 IS NOT NULL").approxQuantile(
        "arr_delay_min", [0.5, 0.9, 0.99, 0.999], 0.0001)
    log(f"Cuantiles del retraso (min) p50={qs[0]}  p90={qs[1]}  p99={qs[2]}  p99.9={qs[3]}")
    log("Decision: los retrasos extremos son REALES (tormentas, fallas), no errores. Se conservan;\n"
        "al modelar conviene un algoritmo robusto (arboles) o limitar valores solo en graficas.")
    anotar(5, "Retrasos > 24 h (conservados)", st["mayor_24h"] or 0)

    # ------------------------------------------------------------------ 6
    banner(6, "Escritura de la zona limpia (Parquet particionado por mes)")
    feat.drop("arr_del15_original").write.mode("overwrite").partitionBy("month").parquet(clean_path)
    clean = spark.read.parquet(clean_path)
    n_clean = clean.count()
    log(f"Filas limpias: {n_clean:,}")
    anotar(6, "Filas limpias", n_clean)

    banner("6b", "Conciliacion (nada se pierde sin explicacion)")
    suma = n_dups + n_q + n_clean
    log(f"crudas {total:,} = duplicadas {n_dups:,} + cuarentena {n_q:,} + limpias {n_clean:,}  ->  {suma:,}")
    log("RESULTADO: " + ("CUADRA, sin perdida injustificada" if suma == total else f"NO CUADRA (dif {total - suma:,})"))

    log("\nAVISO DE FUGA DE INFORMACION (data leakage):\n"
        "  Para PREDECIR antes de la salida solo se pueden usar variables conocidas antes del vuelo\n"
        "  (fecha, hora programada, aerolinea, ruta, distancia, clima...).\n"
        "  dep_delay_min y arr_delay_min son resultados DEL vuelo: se guardan para analisis,\n"
        "  pero NO deben entrar como features del modelo.")

    # ------------------------------------------------------------------ 7
    banner(7, "Exploracion para la presentacion")
    mod = clean.filter("is_delayed_15 IS NOT NULL")
    tasa = mod.agg(F.round(F.avg("is_delayed_15") * 100, 2)).first()[0]
    log(f"Linea base: {tasa}% de los vuelos llegan con >= 15 min de retraso.\n"
        f"Un modelo que siempre diga 'a tiempo' acertaria ~{100 - tasa:.1f}%: ese es el numero a superar en F1/AUC.")
    log("\nRetraso por aerolinea operadora:")
    mod.groupBy("airline_code").agg(F.count("*").alias("vuelos"),
                                    F.round(F.avg("is_delayed_15") * 100, 2).alias("pct_retraso")
                                    ).orderBy(F.desc("pct_retraso")).show(15)
    log("Retraso por hora programada de salida:")
    mod.groupBy("dep_hour").agg(F.round(F.avg("is_delayed_15") * 100, 2).alias("pct_retraso")
                                ).orderBy("dep_hour").show(24)
    log("Retraso por mes:")
    mod.groupBy("month").agg(F.round(F.avg("is_delayed_15") * 100, 2).alias("pct_retraso")
                             ).orderBy("month").show(12)
    log("Aeropuertos de origen con mas retraso (>= 20,000 vuelos):")
    mod.groupBy("origin_code").agg(F.count("*").alias("vuelos"),
                                   F.round(F.avg("is_delayed_15") * 100, 2).alias("pct_retraso")
                                   ).filter("vuelos >= 20000").orderBy(F.desc("pct_retraso")).show(10)

    # ------------------------------------------------------------------ resumen
    # Se construye con literales de Spark (sin pickle de Python): createDataFrame(lista_local)
    # falla con RecursionError en Python 3.14 + este PySpark.
    filas_df = [
        spark.range(1).select(F.lit(str(p)).alias("paso"),
                              F.lit(d).alias("descripcion"),
                              F.lit(int(f)).alias("filas"))
        for p, d, f in RESUMEN
    ]
    resumen_df = reduce(lambda a, b: a.unionByName(b), filas_df)
    (resumen_df.coalesce(1)
     .write.mode("overwrite").option("header", True).csv(f"{base}/reports/limpieza_resumen"))
    log(f"\nTIEMPO TOTAL: {time.time() - t_all:.0f} s  (anotalo para el reporte)")
    log(f"Resumen guardado en {base}/reports/limpieza_resumen")
    spark.stop()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--reconvert", action="store_true")
    a = ap.parse_args()
    main(a.base, a.reconvert)