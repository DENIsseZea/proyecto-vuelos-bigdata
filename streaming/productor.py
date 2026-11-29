"""
productor.py - Simula vuelos en vivo: manda vuelos de diciembre al stream de Kinesis, uno por uno.

Uso (desde la raiz del repo, con credenciales de AWS activas y el stream creado):
  python streaming/productor.py --n 50 --pausa 1
Opciones:
  --n      cuantos vuelos mandar (50 por defecto)
  --pausa  segundos entre vuelo y vuelo (1 por defecto)
  --fecha  AAAA-MM-DD  para mandar solo vuelos de ese dia (opcional)
  --stream nombre del stream (vuelos-stream por defecto)
Cada evento es el mismo JSON que recibe la API, mas 'enviado_en' (ms) para medir la latencia
y 'is_delayed_15' (lo que paso en realidad; solo existe porque es una simulacion).
"""
import argparse
import glob
import json
import os
import time

import boto3
import pandas as pd

CARPETA = os.environ.get("CARPETA_MODELO", "compartir")
CLIMA = ["prcp_mm", "snow_mm", "snwd_mm", "tmax_c", "tmin_c", "awnd_kmh"]


def a_evento(f):
    """Una fila de diciembre -> JSON del contrato (sin los valores vacios)."""
    ev = {"airline_code": f.airline_code, "origin_code": f.origin_code, "dest_code": f.dest_code,
          "flight_date": f.flight_date, "crs_dep_time": int(f.crs_dep_time)}
    if pd.notna(f.flight_number):
        ev["flight_number"] = int(f.flight_number)
    if pd.notna(f.crs_elapsed_min):
        ev["crs_elapsed_min"] = float(f.crs_elapsed_min)
    if pd.notna(f.distance_km):
        ev["distance_km"] = float(f.distance_km)
    clima = {c: float(f[c]) for c in CLIMA if pd.notna(f[c])}
    if clima:
        ev["clima"] = clima
    ev["is_delayed_15"] = int(f.is_delayed_15)
    return ev


def main(a):
    archivos = glob.glob(f"{CARPETA}/clean_enriched_dic/*.parquet")
    if not archivos:
        raise SystemExit(f"No encuentro {CARPETA}/clean_enriched_dic/*.parquet (descomprime compartir_vuelos.zip)")
    df = pd.concat([pd.read_parquet(x) for x in archivos])
    df = df[df["is_delayed_15"].notna()].copy()
    df["flight_date"] = df["flight_date"].astype(str).str[:10]
    if a.fecha:
        df = df[df["flight_date"] == a.fecha]
    if df.empty:
        raise SystemExit("No hay vuelos con ese filtro")
    muestra = df.sample(min(a.n, len(df)), random_state=None)

    kin = boto3.client("kinesis")
    print(f"Mandando {len(muestra)} vuelos a '{a.stream}' (pausa {a.pausa} s). Ctrl+C para parar.")
    for i, (_, f) in enumerate(muestra.iterrows(), 1):
        ev = a_evento(f)
        ev["enviado_en"] = int(time.time() * 1000)          # milisegundos desde 1970
        kin.put_record(StreamName=a.stream, Data=json.dumps(ev).encode(), PartitionKey=ev["origin_code"])
        print(f"  [{i}/{len(muestra)}] {ev['airline_code']} {ev['origin_code']}-{ev['dest_code']} "
              f"{ev['flight_date']} {ev['crs_dep_time']:04d}", flush=True)
        time.sleep(a.pausa)
    print("Listo.")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=50)
    ap.add_argument("--pausa", type=float, default=1.0)
    ap.add_argument("--fecha")
    ap.add_argument("--stream", default="vuelos-stream")
    main(ap.parse_args())
