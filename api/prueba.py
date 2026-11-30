"""
prueba.py - Manda 20 vuelos de diciembre a la API y compara la probabilidad con la que calculo EMR.

Si la API esta bien armada, la probabilidad debe ser la misma que la de predicciones.parquet
(mismo modelo + misma funcion preparar()).

Uso (con la API corriendo en otra terminal, desde la raiz del repo):
  python api/prueba.py
Variables opcionales: API_URL (por defecto http://localhost:8000), CARPETA_MODELO (por defecto compartir)
"""
import glob
import os
import sys

import pandas as pd
import requests

URL = os.environ.get("API_URL", "http://localhost:8000")
CARPETA = os.environ.get("CARPETA_MODELO", "compartir")
LLAVE = ["flight_date", "airline_code", "flight_number", "origin_code", "dest_code", "crs_dep_time"]
CLIMA = ["prcp_mm", "snow_mm", "snwd_mm", "tmax_c", "tmin_c", "awnd_kmh"]
TOLERANCIA = 0.0002   # las probabilidades se guardaron redondeadas a 4 decimales


def fecha(serie):
    return serie.astype(str).str[:10]


def a_json(f):
    """Una fila de diciembre -> JSON del contrato (clima sin los valores vacios)."""
    clima = {c: float(f[c]) for c in CLIMA if pd.notna(f[c])}
    ev = {"airline_code": f.airline_code, "origin_code": f.origin_code, "dest_code": f.dest_code,
          "flight_date": f.flight_date, "crs_dep_time": int(f.crs_dep_time),
          "flight_number": int(f.flight_number)}
    if pd.notna(f.crs_elapsed_min):
        ev["crs_elapsed_min"] = float(f.crs_elapsed_min)
    if pd.notna(f.distance_km):
        ev["distance_km"] = float(f.distance_km)
    if clima:
        ev["clima"] = clima
    return ev


def main():
    print("1) Salud de la API")
    print("  ", requests.get(f"{URL}/salud", timeout=10).json())

    print("\n2) Leyendo vuelos de diciembre y las predicciones de EMR")
    archivos = glob.glob(f"{CARPETA}/clean_enriched_dic/*.parquet")
    dic = pd.concat([pd.read_parquet(a) for a in archivos])
    dic = dic[dic["is_delayed_15"].notna()].copy()      # solo los que el modelo evaluo
    dic["flight_date"] = fecha(dic["flight_date"])
    ref = pd.read_parquet(f"{CARPETA}/predicciones/predicciones.parquet",
                          columns=LLAVE + ["prob_retraso", "pred_retraso"])
    ref["flight_date"] = fecha(ref["flight_date"])
    muestra = dic.sample(20, random_state=42).merge(ref, on=LLAVE, how="left")

    print("\n3) Comparando (API vs EMR)")
    print(f"  {'vuelo':<26}{'API':>8}{'EMR':>8}{'dif':>9}  riesgo")
    ok = 0
    for _, f in muestra.iterrows():
        r = requests.post(f"{URL}/predecir", json=a_json(f), timeout=10)
        if r.status_code != 200:
            print(f"  ERROR {r.status_code}: {r.text[:120]}")
            continue
        r = r.json()
        dif = abs(r["prob_retraso"] - f.prob_retraso)
        ok += dif <= TOLERANCIA
        nombre = f"{f.airline_code} {f.origin_code}-{f.dest_code} {f.flight_date[5:]}"
        print(f"  {nombre:<26}{r['prob_retraso']:>8.4f}{f.prob_retraso:>8.4f}{dif:>9.4f}  {r['nivel_riesgo']}")
    print(f"\n  Coinciden {ok} de {len(muestra)} (tolerancia {TOLERANCIA})")

    print("\n4) Vuelo con aerolinea desconocida (debe responder con 'aviso')")
    raro = {"airline_code": "ZZ", "origin_code": "ATL", "dest_code": "JFK",
            "flight_date": "2019-12-20", "crs_dep_time": 1800}
    print("  ", requests.post(f"{URL}/predecir", json=raro, timeout=10).json())

    sys.exit(0 if ok == len(muestra) else 1)


if __name__ == "__main__":
    main()
