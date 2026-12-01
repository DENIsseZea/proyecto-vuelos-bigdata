"""
consumidor.py - Lee vuelos del stream de Kinesis, le pide la prediccion a la API y guarda en MongoDB (tiempo_real).

Uso (desde la raiz del repo; la API debe estar corriendo en el puerto 8000):
  python streaming/consumidor.py
Opciones:
  --max N          se detiene despues de N vuelos (si no, Ctrl+C)
  --limpiar        borra tiempo_real antes de empezar (util antes de la demo)
  --desde-inicio   lee todo lo que haya en el stream (por defecto solo lo nuevo)
  --api URL        direccion de la API (http://localhost:8000 por defecto)
  --stream NOMBRE  nombre del stream (vuelos-stream por defecto)
Necesita MONGO_URI (y MONGO_DB) en el archivo .env de la raiz.
La latencia es de punta a punta: desde que el productor manda el vuelo hasta que queda guardado en Mongo.
"""
import argparse
import json
import os
import statistics
import time
from datetime import datetime, timezone

import boto3
import requests
from dotenv import load_dotenv
from pymongo import MongoClient

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
# campos que acepta la API (el resto del evento no se le manda)
CONTRATO = ["airline_code", "origin_code", "dest_code", "flight_date", "crs_dep_time",
            "crs_elapsed_min", "distance_km", "flight_number", "clima"]


def procesar(datos, api):
    """Evento de Kinesis -> documento listo para MongoDB (o None si algo falla)."""
    try:
        ev = json.loads(datos)
    except ValueError:
        print("  evento ignorado: no es JSON valido")
        return None
    t = time.time()
    r = requests.post(f"{api}/predecir", json={k: ev[k] for k in CONTRATO if k in ev}, timeout=10)
    ms_api = round((time.time() - t) * 1000)
    if r.status_code != 200:
        print(f"  la API respondio {r.status_code}: {r.text[:100]}")
        return None
    p = r.json()
    ahora = time.time()
    doc = {
        "flight_date": datetime.strptime(ev["flight_date"], "%Y-%m-%d"), "month": int(ev["flight_date"][5:7]),
        "airline_code": ev["airline_code"], "flight_number": ev.get("flight_number"),
        "origin_code": ev["origin_code"], "dest_code": ev["dest_code"],
        "route": f"{ev['origin_code']}-{ev['dest_code']}", "crs_dep_time": ev["crs_dep_time"],
        "is_delayed_15": ev.get("is_delayed_15"),
        "prob_retraso": p["prob_retraso"], "pred_retraso": p["pred_retraso"], "nivel_riesgo": p["nivel_riesgo"],
        "recibido_en": datetime.fromtimestamp(ahora, timezone.utc),
        "latencia_ms": int(ahora * 1000) - ev["enviado_en"],
        "ms_api": ms_api,
    }
    if "aviso" in p:
        doc["aviso"] = p["aviso"]
    return doc


def resumen(lat):
    if lat:
        print(f"\nVuelos procesados: {len(lat)} | latencia promedio: {statistics.mean(lat):.0f} ms | "
              f"mediana: {statistics.median(lat):.0f} ms | maxima: {max(lat)} ms")


def main(a):
    load_dotenv(os.path.join(RAIZ, ".env"))
    col = MongoClient(os.environ["MONGO_URI"])[os.environ.get("MONGO_DB", "Vuelos")].tiempo_real
    col.create_index("recibido_en")
    if a.limpiar:
        col.delete_many({})
        print("tiempo_real vaciada")

    kin = boto3.client("kinesis")
    shards = kin.describe_stream(StreamName=a.stream)["StreamDescription"]["Shards"]
    tipo = "TRIM_HORIZON" if a.desde_inicio else "LATEST"
    iters = [kin.get_shard_iterator(StreamName=a.stream, ShardId=s["ShardId"],
                                    ShardIteratorType=tipo)["ShardIterator"] for s in shards]
    print(f"Escuchando '{a.stream}' ({len(shards)} shard, {tipo}). Ctrl+C para parar.")

    lat = []
    try:
        while not (a.max and len(lat) >= a.max):
            hubo = False
            for i, it in enumerate(iters):
                r = kin.get_records(ShardIterator=it, Limit=100)
                iters[i] = r["NextShardIterator"]
                for rec in r["Records"]:
                    hubo = True
                    doc = procesar(rec["Data"], a.api)
                    if doc is None:
                        continue
                    col.insert_one(doc)
                    lat.append(doc["latencia_ms"])
                    print(f"  {doc['route']:<8} {doc['flight_date']:%Y-%m-%d} {doc['crs_dep_time']:04d}  "
                          f"prob {doc['prob_retraso']:.2f} ({doc['nivel_riesgo']})  latencia {doc['latencia_ms']} ms", flush=True)
                    if a.max and len(lat) >= a.max:
                        break
            time.sleep(0.25)        # GetRecords permite 5 llamadas por segundo por shard
    except KeyboardInterrupt:
        pass
    resumen(lat)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--max", type=int, default=0)
    ap.add_argument("--limpiar", action="store_true")
    ap.add_argument("--desde-inicio", action="store_true")
    ap.add_argument("--api", default="http://localhost:8000")
    ap.add_argument("--stream", default="vuelos-stream")
    main(ap.parse_args())
