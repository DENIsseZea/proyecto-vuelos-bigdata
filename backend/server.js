// Backend Express: consulta MongoDB Atlas y entrega datos al dashboard
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env"), quiet: true });
const express = require("express");
const cors = require("cors");
const { MongoClient } = require("mongodb");

const PUERTO = 3000;
const app = express();
app.use(cors());
app.use(express.json());

// el dashboard (carpeta web/) se sirve desde este mismo servidor: http://localhost:3000
app.use(express.static(path.join(__dirname, "..", "web")));

// direccion de la API de prediccion (FastAPI)
const API_URL = process.env.API_URL || "http://localhost:8000";
const AIRLABS_URL = "https://airlabs.co/api/v9/flights";
const AIRLABS_FIELDS = [
  "hex", "reg_number", "flag", "lat", "lng", "alt", "dir", "speed", "v_speed",
  "flight_number", "flight_icao", "flight_iata", "dep_iata", "arr_iata",
  "airline_iata", "aircraft_icao", "updated", "status"
].join(",");

const cliente = new MongoClient(process.env.MONGO_URI);
let db;

// Ejecuta la consulta, mide el tiempo y responde { ms, datos }
async function responder(res, consulta) {
  const inicio = Date.now();
  try {
    const datos = await consulta();
    res.json({ ms: Date.now() - inicio, datos });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ms: Date.now() - inicio, error: err.message });
  }
}

// Lee "limite" de la URL con valor por defecto y un máximo
function leerLimite(valor, porDefecto) {
  const n = parseInt(valor);
  if (isNaN(n) || n <= 0) return porDefecto;
  return Math.min(n, 1000);
}

// Etapas comunes: agrupar por un campo y calcular vuelos, prob promedio y % riesgo alto
function agruparPor(campo) {
  return [
    { $group: {
        _id: "$" + campo,
        vuelos: { $sum: 1 },
        prob: { $avg: "$prob_retraso" },
        alto: { $sum: { $cond: [{ $eq: ["$nivel_riesgo", "alto"] }, 1, 0] } }
    } },
    { $project: {
        _id: 0,
        [campo]: "$_id",
        vuelos: 1,
        prob_promedio: { $round: ["$prob", 3] },
        pct_alto: { $round: [{ $multiply: [{ $divide: ["$alto", "$vuelos"] }, 100] }, 2] }
    } }
  ];
}

// 1) Documento del modelo
app.get("/api/modelo", (req, res) => {
  responder(res, () => db.collection("modelo").findOne({}, { projection: { _id: 0 } }));
});

// 2) Resumen por aerolínea (se agrega el nombre desde agregados)
app.get("/api/aerolineas", (req, res) => {
  responder(res, async () => {
    const filas = await db.collection("predicciones")
      .aggregate([...agruparPor("airline_code"), { $sort: { prob_promedio: -1 } }]).toArray();
    const nombres = await db.collection("agregados").find({ tipo: "aerolineas" }).toArray();
    const mapa = {};
    nombres.forEach(a => mapa[a.airline_code] = a.nombre);
    return filas.map(f => ({ ...f, nombre: mapa[f.airline_code] || f.airline_code }));
  });
});

// 3) Resumen por aeropuerto de origen, con lat y lon desde agregados
app.get("/api/aeropuertos", (req, res) => {
  responder(res, async () => {
    const filas = await db.collection("predicciones")
      .aggregate([...agruparPor("origin_code"), { $sort: { vuelos: -1 } }]).toArray();
    const coords = await db.collection("agregados").find({ tipo: "aeropuertos" }).toArray();
    const mapa = {};
    coords.forEach(a => mapa[a.origin_code] = a);
    return filas.map(f => ({
      ...f,
      lat: mapa[f.origin_code] ? mapa[f.origin_code].lat : null,
      lon: mapa[f.origin_code] ? mapa[f.origin_code].lon : null
    }));
  });
});

// 4) Rutas con mayor prob promedio (mínimo 100 vuelos)
app.get("/api/rutas", (req, res) => {
  const limite = leerLimite(req.query.limite, 20);
  responder(res, async () => {
    const filas = await db.collection("predicciones").aggregate([
      ...agruparPor("route"),
      { $match: { vuelos: { $gte: 100 } } },
      { $sort: { prob_promedio: -1 } },
      { $limit: limite }
    ]).toArray();
    // coordenadas de origen y destino desde agregados (tipo aeropuertos)
    const aeros = await db.collection("agregados").find({ tipo: "aeropuertos" }).toArray();
    const mapa = {};
    aeros.forEach(a => mapa[a.origin_code] = a);
    return filas.map(f => {
      const [origen, destino] = f.route.split("-");
      const o = mapa[origen] || {};
      const d = mapa[destino] || {};
      return { ...f, origin_code: origen, dest_code: destino,
               olat: o.lat ?? null, olon: o.lon ?? null, dlat: d.lat ?? null, dlon: d.lon ?? null };
    });  });
});

// 5) Prob promedio y vuelos por día
app.get("/api/riesgo-por-dia", (req, res) => {
  responder(res, () => db.collection("predicciones").aggregate([
    { $group: {
        _id: "$flight_date",
        vuelos: { $sum: 1 },
        prob: { $avg: "$prob_retraso" },
        alto: { $sum: { $cond: [{ $eq: ["$nivel_riesgo", "alto"] }, 1, 0] } }
    } },
    { $sort: { _id: 1 } },
    { $project: {
        _id: 0,
        fecha: { $dateToString: { format: "%Y-%m-%d", date: "$_id" } },
        vuelos: 1,
        prob_promedio: { $round: ["$prob", 3] },
        pct_alto: { $round: [{ $multiply: [{ $divide: ["$alto", "$vuelos"] }, 100] }, 2] }
    } }
  ]).toArray());
});

// 6) Predicciones con filtros opcionales
app.get("/api/predicciones", (req, res) => {
  const { aerolinea, origen, destino, fecha, riesgo } = req.query;
  const limite = leerLimite(req.query.limite, 100);
  const filtro = {};
  if (aerolinea) filtro.airline_code = aerolinea.toUpperCase();
  if (origen) filtro.origin_code = origen.toUpperCase();
  if (destino) filtro.dest_code = destino.toUpperCase();
  if (riesgo) filtro.nivel_riesgo = riesgo.toLowerCase();
  if (fecha) {
    // flight_date es tipo fecha: buscamos todo ese día
    const dia = new Date(fecha + "T00:00:00Z");
    if (isNaN(dia)) return res.status(400).json({ ms: 0, error: "fecha inválida, usa AAAA-MM-DD" });
    const siguiente = new Date(dia.getTime() + 24 * 60 * 60 * 1000);
    filtro.flight_date = { $gte: dia, $lt: siguiente };
  }
  responder(res, () => db.collection("predicciones")
    .find(filtro, { projection: { _id: 0 } })
    .sort({ flight_date: 1, crs_dep_time: 1 })
    .limit(limite)
    .toArray());
});

// 7) Últimos eventos de tiempo real
app.get("/api/tiempo-real", (req, res) => {
  const limite = leerLimite(req.query.limite, 50);
  responder(res, () => db.collection("tiempo_real")
    .find({}, { projection: { _id: 0 } })
    .sort({ recibido_en: -1 })
    .limit(limite)
    .toArray());
});

// 8) Resumenes de 2019 (coleccion agregados) para el mapa y las graficas
const TIPOS = ["aeropuertos", "rutas", "aerolineas", "por_hora", "por_mes", "por_dia", "por_clima", "por_anio"];
app.get("/api/agregados", (req, res) => {
  const tipo = req.query.tipo;
  if (!TIPOS.includes(tipo)) return res.status(400).json({ ms: 0, error: "tipo invalido, usa: " + TIPOS.join(", ") });
  responder(res, () => db.collection("agregados")
    .find({ tipo }, { projection: { _id: 0, tipo: 0 } })
    .toArray());
});

// Vuelos activos de AirLabs; la clave solo se usa en el servidor.
app.get("/api/vuelos-activos", async (req, res) => {
  const inicio = Date.now();
  const apiKey = process.env.AIRLABS_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ ms: 0, error: "Falta AIRLABS_API_KEY en el archivo .env." });
  }

  const filtros = [
    ["flight_iata", /^[A-Z0-9]{2,10}$/],
    ["airline_iata", /^[A-Z0-9]{2,3}$/],
    ["dep_iata", /^[A-Z]{3}$/],
    ["arr_iata", /^[A-Z]{3}$/]
  ];
  const params = new URLSearchParams({
    api_key: apiKey,
    _fields: AIRLABS_FIELDS
  });

  for (const [nombre, formato] of filtros) {
    const valor = req.query[nombre];
    if (valor === undefined || valor === "") continue;
    if (typeof valor !== "string" || !formato.test(valor.trim().toUpperCase())) {
      return res.status(400).json({ ms: 0, error: `Filtro ${nombre} inválido.` });
    }
    params.set(nombre, valor.trim().toUpperCase());
  }

  let respuesta;
  try {
    respuesta = await fetch(`${AIRLABS_URL}?${params}`, {
      signal: AbortSignal.timeout(12000)
    });
  } catch (err) {
    const timeout = err.name === "TimeoutError" || err.name === "AbortError";
    return res.status(timeout ? 504 : 502).json({
      ms: Date.now() - inicio,
      error: timeout ? "AirLabs tardó demasiado en responder." : "No se pudo conectar con AirLabs."
    });
  }

  let resultado;
  try {
    resultado = await respuesta.json();
  } catch {
    return res.status(502).json({ ms: Date.now() - inicio, error: "AirLabs devolvió una respuesta inválida." });
  }

  if (!respuesta.ok || resultado?.error) {
    const detalle = typeof resultado?.error === "string"
      ? resultado.error
      : resultado?.error?.message || `HTTP ${respuesta.status}`;
    return res.status(502).json({ ms: Date.now() - inicio, error: `AirLabs rechazó la consulta: ${detalle}` });
  }

  const vuelos = Array.isArray(resultado) ? resultado : resultado?.response;
  if (!Array.isArray(vuelos)) {
    return res.status(502).json({ ms: Date.now() - inicio, error: "AirLabs devolvió un formato de vuelos inesperado." });
  }

  res.json({
    ms: Date.now() - inicio,
    datos: { vuelos, consultado_en: new Date().toISOString() }
  });
});

// 9) Puente a la API de prediccion: asi el dashboard solo habla con este servidor
app.post("/api/predecir", async (req, res) => {
  const inicio = Date.now();
  try {
    const r = await fetch(API_URL + "/predecir", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req.body)
    });
    const datos = await r.json();
    if (!r.ok) return res.status(r.status).json({ ms: Date.now() - inicio, error: JSON.stringify(datos.detail || datos) });
    res.json({ ms: Date.now() - inicio, datos });
  } catch (err) {
    res.status(502).json({ ms: Date.now() - inicio, error: "La API de prediccion no responde (" + API_URL + ")" });
  }
});

// 10) Mapa de calor: % de retraso real y riesgo promedio por hora de salida y dia de la semana (nov-dic)
app.get("/api/hora-dia", (req, res) => {
  responder(res, () => db.collection("predicciones").aggregate([
    { $group: {
        _id: {
          hora: { $mod: [{ $floor: { $divide: ["$crs_dep_time", 100] } }, 24] },
          dia: { $isoDayOfWeek: "$flight_date" }          // 1 = lunes ... 7 = domingo
        },
        vuelos: { $sum: 1 },
        retraso: { $avg: "$is_delayed_15" },
        prob: { $avg: "$prob_retraso" }
    } },
    { $project: {
        _id: 0, hora: "$_id.hora", dia: "$_id.dia", vuelos: 1,
        pct_retraso: { $round: [{ $multiply: ["$retraso", 100] }, 1] },
        prob_promedio: { $round: ["$prob", 3] }
    } }
  ]).toArray());
});

// Conectar a Mongo y luego levantar el servidor
async function iniciar() {
  await cliente.connect();
  db = cliente.db(process.env.MONGO_DB);
  app.listen(PUERTO, () => console.log("Dashboard y backend en http://localhost:" + PUERTO));
}

iniciar().catch(err => { console.error("No se pudo conectar a Mongo:", err.message); process.exit(1); });
