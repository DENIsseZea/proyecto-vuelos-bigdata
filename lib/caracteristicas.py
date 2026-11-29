# caracteristicas.py - columnas que usa el modelo.
# Se usa al entrenar (04_modelo.py) y despues para predecir vuelos nuevos.
import pandas as pd

# solo datos que se saben antes de que salga el vuelo
CATEGORICAS = ["airline_code", "origin_code", "dest_code"]
NUMERICAS = [
    "day_of_month", "day_of_week", "dep_hour", "is_weekend",
    "crs_elapsed_min", "distance_km",
    "origin_lat", "origin_lon", "dest_lat", "dest_lon",
    "prcp_mm", "snow_mm", "snwd_mm", "tmax_c", "tmin_c", "awnd_kmh",
]
VARIABLES = CATEGORICAS + NUMERICAS
OBJETIVO = "is_delayed_15"


def categorias_de(df):
    return {c: sorted(df[c].dropna().astype(str).unique().tolist()) for c in CATEGORICAS}


def preparar(df, categorias):
    X = pd.DataFrame(index=df.index)
    for c in CATEGORICAS:
        # si llega una aerolinea o aeropuerto que no conoce, queda como NaN
        X[c] = pd.Categorical(df[c].astype("string"), categories=categorias[c])
    for c in NUMERICAS:
        X[c] = pd.to_numeric(df[c], errors="coerce").astype("float32")
    return X[VARIABLES]
