"""
04_modelo.py - Entrena LightGBM para predecir si un vuelo llega con 15 min o mas de retraso.
Entrena con ene-sep, valida con oct y prueba con nov-dic.

Uso: spark-submit jobs/04_modelo.py --base $DATALAKE
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import time

import numpy as np
import pandas as pd
import lightgbm as lgb
from sklearn.metrics import accuracy_score, precision_score, recall_score, f1_score, roc_auc_score, confusion_matrix

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
from caracteristicas import CATEGORICAS, OBJETIVO, VARIABLES, categorias_de, preparar  # noqa: E402


def banner(n, titulo):
    print(f"\n{'=' * 72}\nPASO {n}: {titulo}\n{'=' * 72}", flush=True)


def log(msg):
    print(msg, flush=True)


def copiar(origen, destino):
    if origen.startswith("s3://") or destino.startswith("s3://"):
        subprocess.run(["aws", "s3", "sync", origen, destino, "--only-show-errors"], check=True)
    else:
        shutil.copytree(origen, destino, dirs_exist_ok=True)


def main(base, tmp):
    t_all = time.time()
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(f"{tmp}/modelo")
    os.makedirs(f"{tmp}/predicciones")

    banner(1, "Lectura de clean_enriched")
    copiar(f"{base}/clean_enriched/flights", f"{tmp}/datos")
    extra = ["flight_date", "month", "airline_name", "flight_number", "route", "crs_dep_time"]
    df = pd.read_parquet(f"{tmp}/datos", columns=VARIABLES + [OBJETIVO] + extra)
    df["month"] = df["month"].astype(int)
    df = df[df[OBJETIVO].notna()].copy()   # cancelados y desviados no tienen etiqueta
    df[OBJETIVO] = df[OBJETIVO].astype(int)
    log(f"Vuelos: {len(df):,}  |  con retraso: {df[OBJETIVO].mean() * 100:.1f}%")

    banner(2, "Division por meses")
    train = df[df.month <= 9]
    valid = df[df.month == 10]
    test = df[df.month >= 11]
    log(f"train (ene-sep): {len(train):,}  |  valid (oct): {len(valid):,}  |  test (nov-dic): {len(test):,}")

    cats = categorias_de(train)
    X_train, y_train = preparar(train, cats), train[OBJETIVO].values
    X_valid, y_valid = preparar(valid, cats), valid[OBJETIVO].values
    X_test, y_test = preparar(test, cats), test[OBJETIVO].values

    banner(3, "Entrenamiento")
    peso = (1 - y_train.mean()) / y_train.mean()   # hay menos retrasos, les damos mas peso
    params = {
        "objective": "binary", "metric": "auc",
        "learning_rate": 0.1, "num_leaves": 127, "min_data_in_leaf": 200,
        "feature_fraction": 0.8, "bagging_fraction": 0.8, "bagging_freq": 1,
        "scale_pos_weight": round(peso, 3), "seed": 42, "verbose": -1,
    }
    t = time.time()
    d_train = lgb.Dataset(X_train, y_train, categorical_feature=CATEGORICAS)
    d_valid = lgb.Dataset(X_valid, y_valid, reference=d_train)
    modelo = lgb.train(params, d_train, num_boost_round=1000, valid_sets=[d_valid],
                       callbacks=[lgb.early_stopping(50, verbose=False), lgb.log_evaluation(50)])
    t_train = time.time() - t
    log(f"Arboles: {modelo.best_iteration}  |  tiempo: {t_train:.0f} s")

    banner(4, "Umbral")
    # buscamos el umbral con mejor F1 usando octubre
    p_valid = modelo.predict(X_valid, num_iteration=modelo.best_iteration)
    mejor_f1, umbral = 0, 0.5
    for u in np.arange(0.10, 0.91, 0.01):
        f1 = f1_score(y_valid, p_valid >= u)
        if f1 > mejor_f1:
            mejor_f1, umbral = f1, round(float(u), 2)
    log(f"Umbral: {umbral}  (F1 en octubre: {mejor_f1:.4f})")

    banner(5, "Evaluacion con nov-dic")
    p_test = modelo.predict(X_test, num_iteration=modelo.best_iteration)
    pred = (p_test >= umbral).astype(int)
    metricas = {
        "exactitud": accuracy_score(y_test, pred),
        "precision": precision_score(y_test, pred),
        "recall": recall_score(y_test, pred),
        "f1": f1_score(y_test, pred),
        "auc": roc_auc_score(y_test, p_test),
    }
    base_exactitud = 1 - y_test.mean()   # si siempre dijeramos "a tiempo"
    for k, v in metricas.items():
        log(f"  {k:<10} {v:.4f}")
    log(f"  linea base (siempre 'a tiempo'): exactitud {base_exactitud:.4f}, recall 0, f1 0, auc 0.5")
    tn, fp, fn, tp = confusion_matrix(y_test, pred).ravel()
    log(f"\n                 pred. a tiempo   pred. retraso")
    log(f"  real a tiempo  {tn:>14,}   {fp:>13,}")
    log(f"  real retraso   {fn:>14,}   {tp:>13,}")

    banner(6, "Variables mas importantes")
    imp = pd.DataFrame({"variable": modelo.feature_name(), "ganancia": modelo.feature_importance("gain")})
    imp["porcentaje"] = (imp.ganancia / imp.ganancia.sum() * 100).round(2)
    imp = imp.sort_values("porcentaje", ascending=False)
    log(imp[["variable", "porcentaje"]].to_string(index=False))

    banner(7, "Guardado")
    modelo.save_model(f"{tmp}/modelo/modelo.txt", num_iteration=modelo.best_iteration)
    imp.to_csv(f"{tmp}/modelo/importancia.csv", index=False)
    with open(f"{tmp}/modelo/categorias.json", "w") as f:
        json.dump(cats, f)
    with open(f"{tmp}/modelo/metricas.json", "w") as f:
        json.dump({
            "variables": VARIABLES, "umbral": umbral, "arboles": modelo.best_iteration,
            "metricas": {k: round(float(v), 4) for k, v in metricas.items()},
            "linea_base_exactitud": round(float(base_exactitud), 4),
            "matriz_confusion": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
            "filas": {"train": len(train), "valid": len(valid), "test": len(test)},
            "segundos_entrenamiento": round(t_train, 1), "parametros": params,
        }, f, indent=2)

    salida = test[extra + ["origin_code", "dest_code", "airline_code", OBJETIVO]].copy()
    salida["prob_retraso"] = p_test.round(4)
    salida["pred_retraso"] = pred
    salida["nivel_riesgo"] = pd.cut(salida.prob_retraso, [-1, 0.33, 0.66, 1],
                                    labels=["bajo", "medio", "alto"]).astype(str)
    salida.to_parquet(f"{tmp}/predicciones/predicciones.parquet", index=False)

    copiar(f"{tmp}/modelo", f"{base}/models/lightgbm")
    copiar(f"{tmp}/predicciones", f"{base}/predictions/lightgbm")
    log(f"Guardado en {base}/models/lightgbm y {base}/predictions/lightgbm")
    log(f"\nTIEMPO TOTAL: {time.time() - t_all:.0f} s")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--tmp", default="/mnt/tmp/modelo" if os.path.isdir("/mnt/tmp") else "/tmp/modelo")
    a = ap.parse_args()
    main(a.base.rstrip("/"), a.tmp)
