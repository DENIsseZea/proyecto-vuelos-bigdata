"""
app.py - API de prediccion (FastAPI). Carga el modelo LightGBM una sola vez y predice vuelos nuevos.

Uso (desde la RAIZ del repo):
  uvicorn api.app:app --port 8000
Documentacion interactiva: http://localhost:8000/docs

Necesita la carpeta compartir/ en la raiz (o la ruta en la variable CARPETA_MODELO):
  compartir/modelo/modelo.txt, categorias.json, metricas.json  y  compartir/airports.dat
"""
import json
import math
import os
import sys
from datetime import date
from typing import Optional

import lightgbm as lgb
import pandas as pd
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

# misma funcion preparar() que uso el entrenamiento: asi no hay diferencias entre entrenar y predecir
RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(RAIZ, "lib"))
from caracteristicas import preparar  # noqa: E402

CARPETA = os.environ.get("CARPETA_MODELO", os.path.join(RAIZ, "compartir"))
NAN = float("nan")

# ---------------------------------------------------------------- carga (una sola vez al arrancar)
MODELO = lgb.Booster(model_file=f"{CARPETA}/modelo/modelo.txt")
with open(f"{CARPETA}/modelo/categorias.json") as f:
    CATEGORIAS = json.load(f)
with open(f"{CARPETA}/modelo/metricas.json") as f:
    METRICAS = json.load(f)
UMBRAL = METRICAS["umbral"]
CONOCIDAS = {k: set(v) for k, v in CATEGORIAS.items()}   # para avisar de codigos nuevos

# coordenadas por IATA (airports.dat de OpenFlights no tiene encabezado; \N = vacio)
_cols = ["id", "name", "city", "country", "iata", "icao", "lat", "lon", "alt", "tz", "dst", "tz_olson", "tipo", "fuente"]
_ap = pd.read_csv(f"{CARPETA}/airports.dat", header=None, names=_cols, na_values="\\N",
                  usecols=["iata", "lat", "lon"]).dropna().drop_duplicates("iata")
AEROPUERTOS = {r.iata: (float(r.lat), float(r.lon)) for r in _ap.itertuples()}


# ---------------------------------------------------------------- formato de entrada y salida
class Clima(BaseModel):
    prcp_mm: Optional[float] = None
    snow_mm: Optional[float] = None
    snwd_mm: Optional[float] = None
    tmax_c: Optional[float] = None
    tmin_c: Optional[float] = None
    awnd_kmh: Optional[float] = None


class Vuelo(BaseModel):
    airline_code: str
    origin_code: str
    dest_code: str
    flight_date: date
    crs_dep_time: int = Field(ge=0, le=2359, description="hora local programada, formato HHMM (1800 = 6:00 pm)")
    crs_elapsed_min: Optional[float] = None   # si falta, se estima con la distancia
    distance_km: Optional[float] = None       # si falta, se calcula con las coordenadas
    flight_number: Optional[int] = None       # solo informativo, el modelo no lo usa
    clima: Optional[Clima] = None             # si falta, el clima queda vacio (el modelo lo tolera)


class Respuesta(BaseModel):
    prob_retraso: float
    pred_retraso: int
    nivel_riesgo: str
    aviso: Optional[str] = None


# ---------------------------------------------------------------- utilidades
def haversine_km(lat1, lon1, lat2, lon2):
    """Distancia en km sobre la esfera terrestre entre dos coordenadas."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0088 * math.asin(math.sqrt(a))


def nivel(p):
    # mismos cortes que 04_modelo.py: bajo <= 0.33 < medio <= 0.66 < alto
    return "bajo" if p <= 0.33 else "medio" if p <= 0.66 else "alto"


def armar_fila(v: Vuelo):
    """Completa las 19 variables del modelo. Regresa (fila, lista_de_avisos)."""
    avisos = []
    aerolinea, origen, destino = v.airline_code.strip().upper(), v.origin_code.strip().upper(), v.dest_code.strip().upper()

    # codigos que el modelo no vio al entrenar: quedan como NaN y la prediccion es menos confiable
    for campo, valor in (("airline_code", aerolinea), ("origin_code", origen), ("dest_code", destino)):
        if valor not in CONOCIDAS[campo]:
            avisos.append(f"{campo} '{valor}' no se vio en el entrenamiento")

    olat, olon = AEROPUERTOS.get(origen, (NAN, NAN))
    dlat, dlon = AEROPUERTOS.get(destino, (NAN, NAN))
    for cod, lat in ((origen, olat), (destino, dlat)):
        if math.isnan(lat):
            avisos.append(f"aeropuerto '{cod}' sin coordenadas en airports.dat")

    # distancia y duracion: si no vienen, se estiman (aprox. 750 km/h + 30 min de rodaje)
    dist = v.distance_km
    if dist is None:
        dist = NAN if math.isnan(olat + dlat) else haversine_km(olat, olon, dlat, dlon)
    dur = v.crs_elapsed_min
    if dur is None:
        dur = NAN if math.isnan(dist) else 30 + dist / 12.5

    dia_sem = v.flight_date.isoweekday()      # 1 = lunes ... 7 = domingo (igual que BTS)
    c = v.clima
    if c is None:
        # sin clima: todo NaN (igual que un vuelo sin estacion en el entrenamiento)
        prcp = snow = snwd = tmax = tmin = awnd = NAN
    else:
        prcp = NAN if c.prcp_mm is None else c.prcp_mm
        snow = 0.0 if c.snow_mm is None else c.snow_mm     # en el entrenamiento nieve vacia = 0
        snwd = 0.0 if c.snwd_mm is None else c.snwd_mm
        tmax = NAN if c.tmax_c is None else c.tmax_c
        tmin = NAN if c.tmin_c is None else c.tmin_c
        awnd = NAN if c.awnd_kmh is None else c.awnd_kmh

    fila = {
        "airline_code": aerolinea, "origin_code": origen, "dest_code": destino,
        "day_of_month": v.flight_date.day, "day_of_week": dia_sem,
        "dep_hour": (v.crs_dep_time // 100) % 24, "is_weekend": int(dia_sem in (6, 7)),
        "crs_elapsed_min": dur, "distance_km": dist,
        "origin_lat": olat, "origin_lon": olon, "dest_lat": dlat, "dest_lon": dlon,
        "prcp_mm": prcp, "snow_mm": snow, "snwd_mm": snwd, "tmax_c": tmax, "tmin_c": tmin, "awnd_kmh": awnd,
    }
    return fila, avisos


# ---------------------------------------------------------------- endpoints
app = FastAPI(title="API de prediccion de retrasos", version="1.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])  # el dashboard corre en otro puerto


@app.get("/salud")
def salud():
    return {"estado": "ok", "modelo": "lightgbm", "umbral": UMBRAL, "arboles": METRICAS.get("arboles"),
            "variables": len(METRICAS["variables"]), "aeropuertos_con_coordenadas": len(AEROPUERTOS)}


@app.post("/predecir", response_model=Respuesta, response_model_exclude_none=True)
def predecir(v: Vuelo):
    fila, avisos = armar_fila(v)
    X = preparar(pd.DataFrame([fila]), CATEGORIAS)
    prob = round(float(MODELO.predict(X)[0]), 4)
    return Respuesta(prob_retraso=prob, pred_retraso=int(prob >= UMBRAL), nivel_riesgo=nivel(prob),
                     aviso="; ".join(avisos) if avisos else None)
