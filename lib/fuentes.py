"""
fuentes.py - Lee y estandariza UNA fuente de datos a partir de su archivo YAML.

Agregar una fuente nueva = escribir un YAML (ruta, formato, columnas, tipos, unidades, rangos),
sin tocar el codigo del pipeline. Todo se hace con funciones de Spark (JVM), sin UDFs de Python.

Opciones de cada columna en el YAML:
  nombre_original: nombre_canonico                      (solo renombrar)
  nombre_original: {a: nombre, tipo: texto|entero|decimal|fecha,
                    formatos: [{patron: regex, formato: fmt}],   (solo tipo fecha)
                    sumar: x, multiplicar: y,            valor_nuevo = (valor + x) * y   (conversion de unidades)
                    decimales: n, rango: [min, max],     fuera de rango -> null (se cuenta y se informa)
                    relleno_nulos: v}                    nulos -> v
Opciones de la fuente: ruta, formato (csv|parquet), encabezado, columnas_origen (si no hay encabezado),
  valor_nulo, filtros {columna_origen: valor}, exigir_no_nulos [canonicas], llave_unica [canonicas],
  deduplicar (true/false).
"""
import yaml
from pyspark.sql import functions as F

TIPOS = {"texto": "string", "entero": "int", "decimal": "double"}


def cargar_config(ruta):
    with open(ruta, encoding="utf-8") as f:
        return yaml.safe_load(f)


def _fecha(col_str, formatos):
    """Parsea fechas con varios formatos posibles, eligiendo el formato por patron (evita errores del parser)."""
    expr = F.lit(None).cast("date")
    for fm in reversed(formatos):
        expr = F.when(col_str.rlike(fm["patron"]), F.to_date(col_str, fm["formato"])).otherwise(expr)
    return expr


def leer_fuente(spark, cfg, base, log=print):
    ruta = f"{base}/{cfg['ruta']}"
    if cfg.get("formato", "csv") == "parquet":
        raw = spark.read.parquet(ruta)
    else:
        rd = (spark.read.option("header", cfg.get("encabezado", True))
              .option("quote", '"').option("escape", '"'))
        if "valor_nulo" in cfg:
            rd = rd.option("nullValue", cfg["valor_nulo"])
        raw = rd.csv(ruta)
        if not cfg.get("encabezado", True):
            nombres = cfg["columnas_origen"]
            if len(nombres) != len(raw.columns):
                raise ValueError(f"[{cfg['nombre']}] el YAML declara {len(nombres)} columnas y el archivo trae {len(raw.columns)}")
            raw = raw.toDF(*nombres)

    faltan = [c for c in cfg["columnas"] if c not in raw.columns]
    if faltan:
        raise ValueError(f"[{cfg['nombre']}] columnas del YAML que no existen en el archivo: {faltan}")

    for col, val in (cfg.get("filtros") or {}).items():
        raw = raw.filter(F.col(col) == val)

    salida, fuera_rango = [], {}
    for orig, spec in cfg["columnas"].items():
        spec = {"a": spec} if isinstance(spec, str) else dict(spec)
        c = F.col(orig)
        tipo = spec.get("tipo")
        if tipo == "fecha":
            c = _fecha(c.cast("string"), spec["formatos"])
        elif tipo in TIPOS:
            c = c.cast(TIPOS[tipo])
        if "sumar" in spec or "multiplicar" in spec:
            c = (c.cast("double") + F.lit(float(spec.get("sumar", 0)))) * F.lit(float(spec.get("multiplicar", 1)))
        if "decimales" in spec:
            c = F.round(c, int(spec["decimales"]))
        if "rango" in spec:
            lo, hi = spec["rango"]
            fuera = c.isNotNull() & ((c < lo) | (c > hi))
            fuera_rango[spec["a"]] = fuera
            c = F.when(fuera, F.lit(None).cast("double")).otherwise(c)
        if "relleno_nulos" in spec:
            c = F.coalesce(c, F.lit(float(spec["relleno_nulos"])))
        salida.append(c.alias(spec["a"]))

    if fuera_rango:
        fila = raw.agg(*[F.sum(e.cast("int")).alias(n) for n, e in fuera_rango.items()]).first()
        malos = {n: fila[n] for n in fuera_rango if fila[n]}
        log(f"  [{cfg['nombre']}] valores fuera de rango -> null: {malos if malos else 'ninguno'}")

    df = raw.select(*salida)
    n_in = df.count()
    for c in cfg.get("exigir_no_nulos", []):
        df = df.filter(F.col(c).isNotNull())
    llave = cfg.get("llave_unica")
    if llave:
        n_unicas = df.select(*llave).distinct().count()
        n_ok = df.count()
        if n_unicas != n_ok:
            if cfg.get("deduplicar"):
                log(f"  [{cfg['nombre']}] llaves duplicadas {llave}: {n_ok - n_unicas:,} -> se conserva una por llave")
                df = df.dropDuplicates(llave)
            else:
                raise ValueError(f"[{cfg['nombre']}] la llave {llave} no es unica ({n_ok - n_unicas:,} duplicados); "
                                 "una union la multiplicaria. Corrige la fuente o activa 'deduplicar'.")
    n_out = df.count()
    log(f"  [{cfg['nombre']}] filas leidas: {n_in:,}  usables: {n_out:,}")
    return df
