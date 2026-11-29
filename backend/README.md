# Backend Express — Plataforma Predictiva de Retrasos

API en Node.js + Express (puerto **3000**) que consulta MongoDB Atlas (base `Vuelos`) y entrega los datos al dashboard.

## Requisitos
- Node.js 18 o más.
- Archivo `.env` en la **raíz del repo** (no en `backend/`) con:
  ```
  MONGO_URI=mongodb+srv://...
  MONGO_DB=Vuelos
  ```
- Tu IP debe estar permitida en Atlas (Network Access).

## Cómo correrlo
```bash
cd backend
npm install
node server.js        # o: npm start
```
Debe aparecer `Backend en http://localhost:3000`.

## Formato de respuesta
Todas las respuestas tienen la forma:
```json
{ "ms": 1596, "datos": [ ... ] }
```
- `ms`: tiempo de la consulta en milisegundos.
- `datos`: el resultado (lista u objeto).
- Si hay error: `{ "ms": ..., "error": "mensaje" }` con código 400 o 500.

## Endpoints

| Endpoint | Qué regresa |
|----------|-------------|
| `GET /api/modelo` | Documento del modelo (métricas, umbral, importancia, matriz de confusión). |
| `GET /api/aerolineas` | Por aerolínea: `airline_code`, `nombre`, `vuelos`, `prob_promedio`, `pct_alto`. |
| `GET /api/aeropuertos` | Por aeropuerto de origen: `origin_code`, `vuelos`, `prob_promedio`, `pct_alto`, `lat`, `lon`. |
| `GET /api/rutas?limite=20` | Rutas con mayor `prob_promedio` (mínimo 100 vuelos), con `olat`, `olon`, `dlat`, `dlon`. |
| `GET /api/riesgo-por-dia` | Por día: `fecha` (AAAA-MM-DD), `vuelos`, `prob_promedio`, `pct_alto`. |
| `GET /api/predicciones` | Vuelos individuales. Filtros opcionales: `aerolinea`, `origen`, `destino`, `fecha` (AAAA-MM-DD), `riesgo` (bajo/medio/alto), `limite` (100 por defecto). |
| `GET /api/tiempo-real?limite=50` | Últimos eventos de la colección `tiempo_real` (los más recientes primero). |

`limite` acepta como máximo 1000. `pct_alto` es un porcentaje (0-100) y `prob_promedio` va de 0 a 1.

## Ejemplos
```bash
curl "http://localhost:3000/api/predicciones?aerolinea=DL&origen=ATL&limite=5"
curl "http://localhost:3000/api/predicciones?fecha=2019-12-20&riesgo=alto"
```
Desde el dashboard (CORS está habilitado):
```js
const r = await fetch("http://localhost:3000/api/aeropuertos");
const { ms, datos } = await r.json();
```

## Notas
- Las agregaciones (aerolíneas, aeropuertos, rutas, riesgo por día) tardan entre 1.5 y 2.5 segundos en Atlas M0. Ver `consultas.md`.
- `/api/tiempo-real` regresa una lista vacía hasta que corra el flujo de Kinesis.
