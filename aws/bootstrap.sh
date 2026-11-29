#!/bin/bash
# Corre en cada nodo de EMR al arrancar: copia el codigo e instala librerias.
set -e
aws s3 cp --recursive "$1" /home/hadoop/proyecto

# pyyaml para Spark (lo usa 02_enriquecimiento)
for py in /usr/bin/python3 /usr/bin/python3.[0-9]*; do
  [ -x "$py" ] || continue
  case "$py" in *-config) continue ;; esac
  sudo "$py" -m pip --version >/dev/null 2>&1 || sudo "$py" -m ensurepip >/dev/null 2>&1 || true
  sudo "$py" -m pip install -q pyyaml || echo "fallo pyyaml en $py"
done

# librerias del modelo en un venv aparte, para no romper la AWS CLI del sistema
sudo dnf install -y -q libgomp >/dev/null 2>&1 || true
python3 -m venv /home/hadoop/venv
/home/hadoop/venv/bin/pip install -q --upgrade pip
/home/hadoop/venv/bin/pip install -q pandas pyarrow lightgbm scikit-learn pymongo
aws --version
