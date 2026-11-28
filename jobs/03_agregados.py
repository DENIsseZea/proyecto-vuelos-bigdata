"""03_agregados.py - Resumenes pequenos para la demo web (mapa y graficas).

Entrada: {base}/clean_enriched/flights   Salida: {base}/reports/agregados/<tabla>  (JSON, 1 archivo c/u)
Uso: spark-submit jobs/03_agregados.py --base $DATALAKE 2>logs/spark.log | tee logs/agregados.txt
"""
import argparse
from pyspark.sql import SparkSession, functions as F

def main(base):
    spark = SparkSession.builder.appName("agregados_demo").getOrCreate()
    spark.sparkContext.setLogLevel("WARN")
    v = spark.read.parquet(f"{base}/clean_enriched/flights").filter("is_delayed_15 IS NOT NULL")
    pct = F.round(F.avg("is_delayed_15") * 100, 2).alias("pct_retraso")
    n = F.count("*").alias("vuelos")
    out = f"{base}/reports/agregados"

    def guardar(df, nombre):
        df.coalesce(1).write.mode("overwrite").json(f"{out}/{nombre}")
        print(f"  {nombre}: {df.count()} filas", flush=True)

    guardar(v.filter("origin_lat IS NOT NULL").groupBy("origin_code")
              .agg(F.first("origin_lat").alias("lat"), F.first("origin_lon").alias("lon"), n, pct)
              .filter("vuelos >= 1000"), "aeropuertos")
    guardar(v.groupBy("airline_code").agg(F.first("airline_name").alias("nombre"), n, pct)
              .filter("vuelos >= 1000"), "aerolineas")
    guardar(v.groupBy("dep_hour").agg(n, pct), "por_hora")
    guardar(v.groupBy("month").agg(n, pct), "por_mes")
    guardar(v.groupBy("day_of_week").agg(n, pct), "por_dia")
    guardar(v.filter("origin_lat IS NOT NULL AND dest_lat IS NOT NULL")
              .groupBy("origin_code", "dest_code")
              .agg(F.first("origin_lat").alias("olat"), F.first("origin_lon").alias("olon"),
                   F.first("dest_lat").alias("dlat"), F.first("dest_lon").alias("dlon"), n, pct)
              .filter("vuelos >= 2000"), "rutas")
    clima = (F.when(F.col("tmax_c").isNull() & F.col("prcp_mm").isNull(), "sin_dato")
              .when(F.col("snow_mm") > 0, "nieve")
              .when(F.col("prcp_mm") >= 1, "lluvia")
              .otherwise("seco"))
    guardar(v.withColumn("clima", clima).groupBy("clima").agg(n, pct), "por_clima")
    guardar(v.agg(F.min("year").alias("anio_min"), F.max("year").alias("anio_max"), n), "por_anio")
    spark.stop()

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--base", required=True)
    main(ap.parse_args().base)
