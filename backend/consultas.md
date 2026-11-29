# Consultas principales del backend y tiempos medidos

**Entorno de medición**
- MongoDB Atlas M0 (gratuito), base `Vuelos`, colección `predicciones` con 1,319,684 documentos (vuelos nov-dic 2019).
- Backend Express corriendo en WSL Ubuntu 22.04 (Node v26.9.0), conectado a Atlas por internet.
- El tiempo es el campo `ms` que regresa cada endpoint: desde que se lanza la consulta hasta que se tienen los resultados (incluye la red hacia Atlas).
- Cada consulta se ejecutó 3 veces seguidas con `curl`. Fecha de medición: 29-nov-2026.

## Resumen

| # | Endpoint | Tipo | Corrida 1 | Corrida 2 | Corrida 3 | Promedio |
|---|----------|------|----------:|----------:|----------:|---------:|
| 1 | `/api/aerolineas` | Agregación completa | 1623 ms | 1577 ms | 1588 ms | **1596 ms** |
| 2 | `/api/aeropuertos` | Agregación completa + coordenadas | 1820 ms | 1927 ms | 1816 ms | **1854 ms** |
| 3 | `/api/rutas?limite=20` | Agregación completa + filtro + orden | 2059 ms | 3385 ms | 2012 ms | **2485 ms** |
| 4 | `/api/riesgo-por-dia` | Agregación completa por fecha | 1451 ms | 1465 ms | 1442 ms | **1453 ms** |
| 5a | `/api/predicciones?aerolinea=DL&origen=ATL&limite=100` | Búsqueda con índice | 556 ms | 555 ms | 239 ms | **450 ms** |
| 5b | `/api/predicciones?fecha=2019-12-20&riesgo=alto&limite=100` | Búsqueda con índice | 198 ms | 202 ms | 148 ms | **183 ms** |

## 1. Resumen por aerolínea — `/api/aerolineas`

Agrupa todas las predicciones por aerolínea: número de vuelos, probabilidad promedio de retraso y % de vuelos con riesgo alto. El nombre se toma de `agregados` (tipo `aerolineas`).

```js
db.predicciones.aggregate([
  { $group: { _id: "$airline_code", vuelos: { $sum: 1 },
              prob: { $avg: "$prob_retraso" },
              alto: { $sum: { $cond: [{ $eq: ["$nivel_riesgo", "alto"] }, 1, 0] } } } },
  { $project: { airline_code: "$_id", vuelos: 1,
                prob_promedio: { $round: ["$prob", 3] },
                pct_alto: { $round: [{ $multiply: [{ $divide: ["$alto", "$vuelos"] }, 100] }, 2] } } },
  { $sort: { prob_promedio: -1 } }
])
```

## 2. Resumen por aeropuerto — `/api/aeropuertos`

Misma agregación agrupando por `origin_code`, ordenada por número de vuelos. Después se agregan `lat` y `lon` desde `agregados` (tipo `aeropuertos`) para dibujar el mapa.

```js
db.predicciones.aggregate([
  { $group: { _id: "$origin_code", vuelos: { $sum: 1 }, prob: { $avg: "$prob_retraso" },
              alto: { $sum: { $cond: [{ $eq: ["$nivel_riesgo", "alto"] }, 1, 0] } } } },
  { $project: { /* igual que la consulta 1 */ } },
  { $sort: { vuelos: -1 } }
])
db.agregados.find({ tipo: "aeropuertos" })   // coordenadas
```

## 3. Rutas más riesgosas — `/api/rutas?limite=20`

Agrupa por `route`, se queda solo con rutas de al menos 100 vuelos y regresa las de mayor probabilidad promedio. Las coordenadas de origen y destino salen de `agregados` (tipo `aeropuertos`).

```js
db.predicciones.aggregate([
  { $group: { _id: "$route", vuelos: { $sum: 1 }, prob: { $avg: "$prob_retraso" }, /* ... */ } },
  { $project: { /* igual que la consulta 1 */ } },
  { $match: { vuelos: { $gte: 100 } } },
  { $sort: { prob_promedio: -1 } },
  { $limit: 20 }
])
```

## 4. Riesgo por día — `/api/riesgo-por-dia`

Agrupa por `flight_date` (61 días de nov-dic) y regresa vuelos, probabilidad promedio y % de riesgo alto por día, ordenado por fecha.

```js
db.predicciones.aggregate([
  { $group: { _id: "$flight_date", vuelos: { $sum: 1 }, prob: { $avg: "$prob_retraso" }, /* ... */ } },
  { $sort: { _id: 1 } },
  { $project: { fecha: { $dateToString: { format: "%Y-%m-%d", date: "$_id" } }, /* ... */ } }
])
```

## 5. Búsqueda de predicciones con filtros — `/api/predicciones`

Filtros opcionales: `aerolinea`, `origen`, `destino`, `fecha`, `riesgo`, y `limite` (100 por defecto, máximo 1000). Como `flight_date` es tipo fecha, el filtro `fecha` busca el rango de ese día.

```js
// 5a
db.predicciones.find({ airline_code: "DL", origin_code: "ATL" })
  .sort({ flight_date: 1, crs_dep_time: 1 }).limit(100)

// 5b
db.predicciones.find({ flight_date: { $gte: ISODate("2019-12-20"), $lt: ISODate("2019-12-21") },
                       nivel_riesgo: "alto" })
  .sort({ flight_date: 1, crs_dep_time: 1 }).limit(100)
```

## Observaciones

- **Agregaciones (1 a 4): entre 1.4 y 2.5 segundos.** Tienen que leer los 1.3 millones de documentos completos, porque calculan promedios sobre toda la colección, así que los índices no ayudan. Además el clúster M0 es compartido y tiene recursos limitados.
- **Búsquedas con filtro (5): entre 0.15 y 0.55 segundos**, de 3 a 10 veces más rápidas. Usan los índices de `airline_code`, `origin_code`, `flight_date` y `nivel_riesgo`, y solo regresan 100 documentos.
- La corrida 2 de rutas (3385 ms) salió más lenta que las otras dos; probablemente fue carga del clúster compartido. La mediana es 2059 ms.
- **Posible mejora:** como los datos de nov-dic no cambian, las agregaciones se podrían precalcular (por ejemplo con `$out` o en el job de Spark) o guardar en memoria en el backend, para responder en milisegundos.

