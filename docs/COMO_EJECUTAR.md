# Cómo ejecutar el proyecto

Guía para correr en tu máquina el sistema completo: API de predicción, backend, dashboard y la
simulación de vuelos en tiempo real con Kinesis. Solo la simulación (y el pipeline) necesitan AWS.

## 0. Qué necesitas instalado (WSL Ubuntu)

| Herramienta | Para qué | Cómo comprobar |
|---|---|---|
| Python 3.10 o más | API y Kinesis | `python3 --version` |
| `python3-venv` | entorno virtual | `sudo apt install python3-full python3-venv` |
| Node.js 18 o más | backend | `node --version` |
| Git | traer el código | `git --version` |
| AWS CLI + credenciales | **solo** la simulación y el pipeline | `aws --version` |

## 1. Traer el código

```bash
git clone https://github.com/DENIsseZea/proyecto-vuelos-bigdata.git
cd proyecto-vuelos-bigdata
```

## 2. Dos cosas que NO están en Git

**a) `compartir/`**: modelo, predicciones y vuelos de diciembre (~42 MB). Baja `compartir_vuelos.zip`
del Drive del equipo y descomprímelo **en la raíz del repo**:

```bash
unzip /ruta/a/compartir_vuelos.zip
ls compartir/modelo/        # debe mostrar modelo.txt, categorias.json, metricas.json, importancia.csv
```

**b) `.env`**: conexión a MongoDB Atlas. Crea el archivo `.env` en la **raíz del repo**:

```
MONGO_URI=mongodb+srv://TU_USUARIO:TU_CONTRASEÑA@CLUSTER.mongodb.net/
MONGO_DB=Vuelos
AIRLABS_API_KEY=TU_CLAVE_REGENERADA
```

Agrega una clave nueva de AirLabs desde tu dashboard. La clave compartida anteriormente debe
regenerarse. No subas `.env` a Git ni pongas la clave en el frontend. Tu IP debe estar permitida
en Atlas (*Network Access*).

## 3. Preparar el entorno (una sola vez)

```bash
./scripts/preparar_entorno.sh
```

Crea el `venv`, instala las librerías de Python y del backend, y avisa si falta algo (`FALTA: ...`).

## 4. Arrancar el sistema

```bash
./scripts/iniciar.sh
```

Arranca la API de predicción (puerto 8000) y el backend con el dashboard (puerto 3000).
Abre **http://localhost:3000**. Ctrl+C apaga todo.

| Pestaña | Qué muestra |
|---|---|
| Resumen | Indicadores, mapa de calor (hora × día) y gráficas de 2019 |
| Mapa | Aeropuertos y rutas con más retraso |
| Modelo | Desempeño del modelo explicado en palabras simples |
| Predicciones | Vuelos de nov–dic con su probabilidad de retraso, con filtros |
| Tiempo real | Vuelos que llegan por Kinesis |
| Vuelos activos | Posiciones globales de AirLabs; filtros por vuelo, aerolínea y aeropuertos; actualiza cada 60 segundos |
| Consulta tu vuelo | Predice el riesgo de un vuelo nuevo con el modelo |

Para comprobar que la API calcula igual que el modelo en EMR (con el sistema corriendo, en otra terminal):

```bash
./scripts/iniciar.sh prueba        # debe terminar en "Coinciden 20 de 20"
```

## 5. Simulación en tiempo real (Kinesis)

Necesita el sistema corriendo (paso 4) y AWS Academy: inicia el lab y copia las credenciales de
*AWS Details* a `~/.aws/credentials` (caducan en cada sesión). En otra terminal:

```bash
./scripts/simular.sh 30
```

Crea el stream, manda 30 vuelos (uno por segundo), los predice con la API, los guarda en MongoDB,
muestra la latencia promedio y **borra el stream al terminar**. Los vuelos aparecen en la pestaña
*Tiempo real* del dashboard.

## 6. Pipeline en AWS (solo si hay que regenerar los datos)

```bash
./aws/levantar.sh            # todo: 01 → 02 → 03 → 04 → 05 (unos 30–40 min)
```

El clúster se apaga solo al terminar. Ver el `README.md` para los otros modos.

## 7. Al terminar

Comprueba que no quedó nada encendido en AWS (las dos tablas deben salir vacías):

```bash
aws kinesis list-streams --query "StreamNames" --output table
aws emr list-clusters --active --query "Clusters[].[Id,Status.State]" --output table
```

Después da **End Lab** en AWS Academy.

## 8. Problemas frecuentes

| Mensaje | Causa y solución |
|---|---|
| `Falta preparar el entorno` | Corre `./scripts/preparar_entorno.sh`. |
| `La API no arranco` | Revisa `/tmp/vuelos_api.log`. Casi siempre falta `compartir/` en la raíz del repo. |
| `El backend no arranco` | Revisa `/tmp/vuelos_backend.log`. Falta `.env` o tu IP no está permitida en Atlas. |
| `Address already in use` | Ya hay una copia corriendo. Ciérrala con Ctrl+C. |
| `El sistema no esta corriendo` (simular.sh) | Primero `./scripts/iniciar.sh` en otra terminal. |
| `No hay credenciales de AWS validas` | Inicia el lab y copia las credenciales nuevas. |
| `AVISO: no se pudo borrar el stream` | Bórralo a mano: `./streaming/stream.sh borrar`. |
| `\r: command not found` en un `.sh` | Saltos de línea de Windows: `sed -i 's/\r$//' archivo.sh`. |
| `error: externally-managed-environment` | Usaste `pip` fuera del venv. Usa `./scripts/preparar_entorno.sh`. |

## 9. Costos (AWS Academy, $50 por cuenta)

- Un stream de Kinesis cobra **por hora encendido**; `simular.sh` lo borra solo al terminar.
- Un clúster EMR se apaga solo; una corrida del pipeline cuesta unos $0.20–0.30.
- S3 (~4 GB) cuesta menos de $0.10 al mes.
