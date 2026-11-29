"""
cargar.py - Carga a MongoDB las predicciones, los agregados y las metricas del modelo.
Lee los archivos de compartir/ y la conexion de MONGO_URI en el archivo .env

Uso: python mongo/cargar.py
"""
import glob
import json
import os
import time

import pandas as pd
from dotenv import load_dotenv
from pymongo import MongoClient
from pymongo.errors import BulkWriteError, OperationFailure

CARPETA = "compartir"
LOTE = 10000


def cargar_predicciones(db):
    df = pd.read_parquet(f"{CARPETA}/predicciones/predicciones.parquet")
    df["flight_date"] = pd.to_datetime(df["flight_date"])
    print(f"predicciones: {len(df):,} vuelos por cargar")

    db.predicciones.drop()
    t = time.time()
    cargados = 0
    try:
        for i in range(0, len(df), LOTE):
            docs = df.iloc[i:i + LOTE].to_dict("records")
            db.predicciones.insert_many(docs, ordered=False)
            cargados += len(docs)
            print(f"  {cargados:,} / {len(df):,}", end="\r", flush=True)
    except (BulkWriteError, OperationFailure) as e:
        # en el M0 puede pasar si se llena el espacio
        print(f"\n  se detuvo la carga: {str(e)[:150]}")
    print(f"\n  cargados: {cargados:,} en {time.time() - t:.0f} s")


def cargar_agregados(db):
    db.agregados.drop()
    total = 0
    for carpeta in sorted(glob.glob(f"{CARPETA}/agregados/*")):
        tipo = os.path.basename(carpeta)
        docs = []
        for archivo in glob.glob(f"{carpeta}/*.json"):
            with open(archivo) as f:
                docs += [dict(json.loads(linea), tipo=tipo) for linea in f if linea.strip()]
        if docs:
            db.agregados.insert_many(docs)
            total += len(docs)
            print(f"  agregados/{tipo}: {len(docs)}")
    print(f"agregados: {total} documentos")


def cargar_modelo(db):
    with open(f"{CARPETA}/modelo/metricas.json") as f:
        doc = json.load(f)
    imp = pd.read_csv(f"{CARPETA}/modelo/importancia.csv")
    doc["importancia"] = imp[["variable", "porcentaje"]].to_dict("records")
    doc["nombre"] = "lightgbm"
    db.modelo.drop()
    db.modelo.insert_one(doc)
    print("modelo: metricas e importancia cargadas")


def crear_indices(db):
    for campo in ["airline_code", "origin_code", "dest_code", "route", "flight_date", "nivel_riesgo"]:
        db.predicciones.create_index(campo)
    db.agregados.create_index("tipo")
    print("indices creados")


if __name__ == "__main__":
    load_dotenv()
    db = MongoClient(os.environ["MONGO_URI"])["Vuelos"]
    t_all = time.time()
    cargar_modelo(db)
    cargar_agregados(db)
    cargar_predicciones(db)
    crear_indices(db)
    print(f"\nTIEMPO TOTAL: {time.time() - t_all:.0f} s")
