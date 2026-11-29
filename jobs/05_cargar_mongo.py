"""
05_cargar_mongo.py - Carga a MongoDB las predicciones, los agregados y las metricas del modelo,
leyendo directo del data lake (S3).

La conexion se lee de un archivo .env guardado en S3 (no va en el codigo ni en los argumentos).
Uso: python jobs/05_cargar_mongo.py --base s3://BUCKET/datalake --env s3://BUCKET/secrets/mongo.env
"""
import argparse
import glob
import json
import os
import shutil
import subprocess
import time

import pandas as pd
from pymongo import MongoClient
from pymongo.errors import BulkWriteError, OperationFailure

LOTE = 10000


def banner(n, titulo):
    print(f"\n{'=' * 72}\nPASO {n}: {titulo}\n{'=' * 72}", flush=True)


def log(msg):
    print(msg, flush=True)


def copiar(origen, destino, carpeta=True):
    if origen.startswith("s3://"):
        subprocess.run(["aws", "s3", "sync" if carpeta else "cp", origen, destino, "--only-show-errors"], check=True)
    elif carpeta:
        shutil.copytree(origen, destino, dirs_exist_ok=True)
    else:
        shutil.copy(origen, destino)


def leer_env(ruta):
    valores = {}
    with open(ruta) as f:
        for linea in f:
            if "=" in linea and not linea.strip().startswith("#"):
                k, v = linea.strip().split("=", 1)
                valores[k.strip()] = v.strip().strip('"').strip("'")
    return valores


def main(base, env, tmp):
    t_all = time.time()
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)

    banner(1, "Descarga desde S3")
    copiar(env, f"{tmp}/mongo.env", carpeta=False)
    conf = leer_env(f"{tmp}/mongo.env")
    copiar(f"{base}/models/lightgbm", f"{tmp}/modelo")
    copiar(f"{base}/predictions/lightgbm", f"{tmp}/predicciones")
    copiar(f"{base}/reports/agregados", f"{tmp}/agregados")
    db = MongoClient(conf["MONGO_URI"])[conf.get("MONGO_DB", "Vuelos")]
    log(f"Base de datos: {db.name}")

    banner(2, "Coleccion modelo")
    with open(f"{tmp}/modelo/metricas.json") as f:
        doc = json.load(f)
    doc["importancia"] = pd.read_csv(f"{tmp}/modelo/importancia.csv")[["variable", "porcentaje"]].to_dict("records")
    doc["nombre"] = "lightgbm"
    db.modelo.drop()
    db.modelo.insert_one(doc)
    log("metricas e importancia cargadas")

    banner(3, "Coleccion agregados")
    db.agregados.drop()
    for carpeta in sorted(glob.glob(f"{tmp}/agregados/*")):
        tipo = os.path.basename(carpeta)
        docs = []
        for archivo in glob.glob(f"{carpeta}/*.json"):
            with open(archivo) as f:
                docs += [dict(json.loads(l), tipo=tipo) for l in f if l.strip()]
        if docs:
            db.agregados.insert_many(docs)
            log(f"  {tipo}: {len(docs)}")

    banner(4, "Coleccion predicciones")
    df = pd.read_parquet(f"{tmp}/predicciones")
    df["flight_date"] = pd.to_datetime(df["flight_date"])
    db.predicciones.drop()
    t = time.time()
    cargados = 0
    try:
        for i in range(0, len(df), LOTE):
            docs = df.iloc[i:i + LOTE].to_dict("records")
            db.predicciones.insert_many(docs, ordered=False)
            cargados += len(docs)
            if cargados % 100000 == 0 or cargados == len(df):
                log(f"  {cargados:,} / {len(df):,}")
    except (BulkWriteError, OperationFailure) as e:
        log(f"  se detuvo la carga: {str(e)[:150]}")
    log(f"cargados: {cargados:,} en {time.time() - t:.0f} s")

    banner(5, "Indices")
    for campo in ["airline_code", "origin_code", "dest_code", "route", "flight_date", "nivel_riesgo"]:
        db.predicciones.create_index(campo)
    db.agregados.create_index("tipo")
    log("indices creados")
    log(f"\nTIEMPO TOTAL: {time.time() - t_all:.0f} s")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--env", required=True, help="archivo .env con MONGO_URI (en S3 o local)")
    ap.add_argument("--tmp", default="/mnt/tmp/mongo" if os.path.isdir("/mnt/tmp") else "/tmp/mongo")
    a = ap.parse_args()
    main(a.base.rstrip("/"), a.env, a.tmp)
