# Cómo ejecutar el proyecto (guía para el equipo)

Sirve para correr en tu máquina la **API de predicción**, el **backend**, el **dashboard** y la demo de **Kinesis**.
No necesitas AWS para API, backend y dashboard; solo para Kinesis (y para reentrenar el modelo).

## 0. Qué necesitas instalado (WSL Ubuntu)

| Herramienta | Para qué | Cómo comprobar |
|---|---|---|
| Python 3.10 o más | API y Kinesis | `python3 --version` |
| `python3-venv` | entorno virtual | `sudo apt install python3-full python3-venv` |
| Node.js 18 o más | backend | `node --version` |
| Git | traer el código | `git --version` |
| AWS CLI + credenciales | **solo Kinesis** | `aws --version` |

## 1. Traer el código

```bash
git clone git@github.com:DENIsseZea/proyecto-vuelos-bigdata.git
cd proyecto-vuelos-bigdata
git checkout main && git pull
```

## 2. Dos cosas que NO están en Git (hay que pedirlas)

**a) `compartir/`**: modelo, predicciones y datos de diciembre (~42 MB). Baja `compartir_vuelos.zip` del Drive del equipo y descomprímelo **en la raíz del repo**:

```bash
unzip /ruta/a/compartir_vuelos.zip
ls compartir/modelo/        # debe mostrar modelo.txt, categorias.json, metricas.json, importancia.csv
```

**b) `.env`**: conexión a MongoDB Atlas. Crea el archivo `.env` en la **raíz del repo** (no dentro de `backend/`):

```
MONGO_URI=mongodb+srv://TU_USUARIO:TU_CONTRASEÑA@CLUSTER.mongodb.net/
MONGO_DB=Vuelos
```

Pide a Karim la dirección del clúster y tu usuario de Atlas. **No subas este archivo a Git ni lo pegues en chats públicos** (ya está en el `.gitignore`). Además, tu IP debe estar permitida en Atlas → *Network Access*.

## 3. Preparar el entorno (una sola vez)

```bash
./scripts/preparar_entorno.sh
```

Crea el `venv`, instala las librerías de Python y del backend, y te dice qué falta (`FALTA: ...`). Si algo sale en `FALTA`, arréglalo y vuelve a correrlo.

## 4. Arrancar las partes

Cada una va en **su propia terminal** y se deja corriendo (Ctrl+C la detiene). Siempre desde la raíz del repo:

| Parte | Comando | Puerto | Para comprobar |
|---|---|---|---|
| API de predicción | `./scripts/iniciar.sh api` | 8000 | http://localhost:8000/salud y `/docs` |
| Backend | `./scripts/iniciar.sh backend` | 3000 | http://localhost:3000/api/modelo |
| Dashboard | `./scripts/iniciar.sh dashboard` | 8080 | http://localhost:8080 |

Prueba de la API (con la API corriendo en otra terminal). Debe terminar en **"Coinciden 20 de 20"**:

```bash
./scripts/iniciar.sh prueba
```

Ejemplo manual de una predicción:

```bash
curl -X POST localhost:8000/predecir -H "Content-Type: application/json" \
  -d '{"airline_code":"DL","origin_code":"ATL","dest_code":"JFK","flight_date":"2019-12-20","crs_dep_time":1800}'
```

## 5. Demo de tiempo real (Kinesis)

Necesita AWS Academy: inicia el lab y copia las credenciales de *AWS Details* a `~/.aws/credentials` (caducan en cada sesión). Tienen que estar corriendo la **API (8000)** y, para verlo por el backend, el **backend (3000)**.

```bash
./streaming/stream.sh crear                    # 1. crea el stream (1 shard)
./scripts/iniciar.sh consumidor --limpiar      # 2. terminal A: escucha y guarda en MongoDB (arrancar ANTES)
./scripts/iniciar.sh productor --n 30 --pausa 1   # 3. terminal B: manda 30 vuelos
curl "http://localhost:3000/api/tiempo-real?limite=5"   # 4. verlos por el backend
# Ctrl+C en el consumidor: imprime la latencia promedio
./streaming/stream.sh borrar                   # 5. SIEMPRE: borrar el stream
```

Comprueba que no quedó nada encendido (la tabla de streams debe salir vacía; el borrado puede tardar un minuto):

```bash
aws kinesis list-streams --query "StreamNames" --output table
aws emr list-clusters --active --query "Clusters[].[Id,Status.State]" --output table
```

## 6. Orden recomendado para la demo completa

1. API (`iniciar.sh api`) → 2. Backend (`iniciar.sh backend`) → 3. Dashboard (`iniciar.sh dashboard`) → 4. Kinesis (sección 5).

## 7. Problemas frecuentes

| Mensaje | Causa y solución |
|---|---|
| `error: externally-managed-environment` | Usaste `pip` fuera del venv. Usa `./scripts/preparar_entorno.sh` o `source venv/bin/activate`. |
| `Could not open .../compartir/modelo/modelo.txt` | Falta `compartir/` o quedó en otra carpeta. Debe existir `./compartir/modelo/modelo.txt`. |
| `ensurepip is not available` / falla el venv | `sudo apt install python3-full python3-venv` y repite. |
| `No se pudo conectar a Mongo` (backend) | Falta `.env` en la raíz, o tu IP no está permitida en Atlas (*Network Access*). |
| `Failed to connect to localhost port 3000` | El backend no está corriendo: `./scripts/iniciar.sh backend` en otra terminal. |
| `Address already in use` | Ese puerto ya está ocupado (otra copia corriendo). Ciérrala con Ctrl+C. |
| `\r: command not found` en un `.sh` | Saltos de línea de Windows. Arregla con `sed -i 's/\r$//' archivo.sh`. |
| `ExpiredToken` / `Unable to locate credentials` (AWS) | Las credenciales del lab caducan. Inicia el lab y copia las nuevas. |
| `ResourceNotFoundException` (Kinesis) | El stream no existe: `./streaming/stream.sh crear`. |
| Consumidor no muestra nada | Se arrancó después del productor (lee solo lo nuevo). Usa `--desde-inicio` o repite el orden. |

## 8. Costos (AWS Academy, presupuesto de $50 por cuenta)

- Un stream de Kinesis cobra **por hora encendido**: bórralo siempre al terminar.
- Un clúster EMR se apaga solo (`--auto-terminate`); una corrida del pipeline cuesta ~$0.20–0.30.
- S3 (~4 GB) cuesta menos de $0.10 al mes.
