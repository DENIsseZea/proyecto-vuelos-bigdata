// app.js - Dashboard: todo se pide al backend (mismo servidor, http://localhost:3000)

const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const CLIMAS = { seco: "Seco", lluvia: "Lluvia", nieve: "Nieve", sin_dato: "Sin dato" };
const VARIABLES = {
  origin_code: "Aeropuerto de origen", dest_code: "Aeropuerto de destino", dep_hour: "Hora de salida",
  prcp_mm: "Lluvia", airline_code: "Aerolínea", day_of_month: "Día del mes", tmax_c: "Temperatura máxima",
  tmin_c: "Temperatura mínima", day_of_week: "Día de la semana", awnd_kmh: "Viento", snow_mm: "Nieve",
  snwd_mm: "Nieve acumulada", crs_elapsed_min: "Duración programada", distance_km: "Distancia",
  origin_lat: "Latitud origen", origin_lon: "Longitud origen", dest_lat: "Latitud destino",
  dest_lon: "Longitud destino", is_weekend: "Fin de semana"
};
const AZUL = "#0d6efd";

// ---------------------------------------------------------------- utilidades
async function pedir(ruta, opciones) {
  const res = await fetch(ruta, opciones);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || "Error " + res.status);
  return json.datos;
}

function mostrarError(msg) {
  const caja = document.getElementById("error");
  caja.textContent = msg;
  caja.classList.toggle("d-none", !msg);
}

const num = n => Number(n).toLocaleString("es-MX");
const pct = n => Number(n).toFixed(1) + " %";
const hora = hhmm => String(hhmm).padStart(4, "0").replace(/(\d\d)(\d\d)/, "$1:$2");
const fecha = f => String(f || "").slice(0, 10);

function colorRetraso(p) {           // p = % de vuelos con retraso
  if (p < 15) return "#198754";
  if (p <= 20) return "#ffc107";
  return "#dc3545";
}

function etiquetaRiesgo(nivel) {
  const color = { bajo: "success", medio: "warning text-dark", alto: "danger" }[nivel] || "secondary";
  return `<span class="badge bg-${color}">${nivel}</span>`;
}

function barras(id, etiquetas, valores, horizontal = false) {
  new Chart(document.getElementById(id), {
    type: "bar",
    data: { labels: etiquetas, datasets: [{ data: valores, backgroundColor: AZUL }] },
    options: {
      indexAxis: horizontal ? "y" : "x",
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { [horizontal ? "x" : "y"]: { beginAtZero: true, title: { display: true, text: "% con retraso" } } }
    }
  });
}

// ---------------------------------------------------------------- 1. resumen
async function cargarResumen() {
  const [anio, horas, dias, meses, climas, aerolineas, aeropuertos] = await Promise.all(
    ["por_anio", "por_hora", "por_dia", "por_mes", "por_clima", "aerolineas", "aeropuertos"]
      .map(t => pedir("/api/agregados?tipo=" + t)));

  const total = anio[0] ? anio[0].vuelos : 0;
  const conRetraso = meses.reduce((s, m) => s + m.vuelos * m.pct_retraso / 100, 0);
  const kpis = [
    ["Vuelos analizados", num(total)],
    ["Llegaron con 15 min o más de retraso", pct(conRetraso / total * 100)],
    ["Aerolíneas", aerolineas.length],
    ["Aeropuertos de origen", aeropuertos.length]
  ];
  document.getElementById("kpis").innerHTML = kpis.map(([etq, val]) => `
    <div class="col-6 col-lg-3"><div class="card kpi"><div class="card-body">
      <div class="valor">${val}</div><div class="etiqueta">${etq}</div>
    </div></div></div>`).join("");

  horas.sort((a, b) => a.dep_hour - b.dep_hour);
  barras("g-hora", horas.map(h => h.dep_hour + ":00"), horas.map(h => h.pct_retraso));
  dias.sort((a, b) => a.day_of_week - b.day_of_week);
  barras("g-dia", dias.map(d => DIAS[d.day_of_week - 1]), dias.map(d => d.pct_retraso));
  meses.sort((a, b) => a.month - b.month);
  barras("g-mes", meses.map(m => MESES[m.month - 1]), meses.map(m => m.pct_retraso));
  barras("g-clima", climas.map(c => CLIMAS[c.clima] || c.clima), climas.map(c => c.pct_retraso));
  aerolineas.sort((a, b) => b.pct_retraso - a.pct_retraso);
  barras("g-aerolineas", aerolineas.map(a => a.nombre), aerolineas.map(a => a.pct_retraso), true);
}

// ---------------------------------------------------------------- 2. mapa
let mapa = null;
async function cargarMapa() {
  if (mapa) { mapa.invalidateSize(); return; }
  mapa = L.map("mapa").setView([39, -97], 4);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "© OpenStreetMap"
  }).addTo(mapa);

  const [aeropuertos, rutas] = await Promise.all([
    pedir("/api/agregados?tipo=aeropuertos"), pedir("/api/agregados?tipo=rutas")]);

  rutas.sort((a, b) => b.pct_retraso - a.pct_retraso).slice(0, 20).forEach(r => {
    L.polyline([[r.olat, r.olon], [r.dlat, r.dlon]], { color: colorRetraso(r.pct_retraso), weight: 2, opacity: 0.8 })
      .bindTooltip(`${r.origin_code} → ${r.dest_code}<br>${pct(r.pct_retraso)} con retraso (${num(r.vuelos)} vuelos)`)
      .addTo(mapa);
  });
  aeropuertos.filter(a => a.lat != null).forEach(a => {
    L.circleMarker([a.lat, a.lon], {
      radius: 3 + Math.sqrt(a.vuelos) / 45, color: "#333", weight: 1,
      fillColor: colorRetraso(a.pct_retraso), fillOpacity: 0.85
    }).bindTooltip(`${a.origin_code}<br>${pct(a.pct_retraso)} con retraso (${num(a.vuelos)} vuelos)`)
      .addTo(mapa);
  });
}

// ---------------------------------------------------------------- 3. modelo
async function cargarModelo() {
  const m = await pedir("/api/modelo");
  const met = m.metricas, mc = m.matriz_confusion, f = m.filas;
  const retrasos = mc.tp + mc.fn;

  document.getElementById("modelo-descripcion").innerHTML = `
    Antes de que salga un vuelo, el modelo (LightGBM) calcula la probabilidad de que llegue con 15 minutos
    o más de retraso, usando la aerolínea, los aeropuertos, la fecha, la hora y el clima del día.
    Se entrenó con ${num(f.train)} vuelos de enero a septiembre de 2019, se ajustó con octubre y se probó con
    ${num(f.test)} vuelos de noviembre y diciembre que nunca había visto.
    Si la probabilidad es de ${Math.round(m.umbral * 100)} % o más, el modelo avisa "retraso".`;

  const kpis = [
    [pct(met.recall * 100), "de los retrasos reales los detectó",
     `De cada 100 vuelos que sí se retrasaron, el modelo avisó en ${Math.round(met.recall * 100)}.`],
    [pct(met.precision * 100), "de sus avisos fueron correctos",
     `Al azar solo ${pct(retrasos / (mc.tp + mc.fn + mc.tn + mc.fp) * 100)} de los vuelos se retrasan.`],
    [met.auc.toFixed(3), "AUC",
     "Qué tan bien separa vuelos con y sin retraso: 0.5 es adivinar y 1.0 es perfecto."]
  ];
  document.getElementById("modelo-kpis").innerHTML = kpis.map(([val, etq, txt]) => `
    <div class="col-md-4"><div class="card kpi h-100"><div class="card-body">
      <div class="valor">${val}</div><div class="fw-semibold">${etq}</div>
      <div class="etiqueta mt-1">${txt}</div>
    </div></div></div>`).join("");

  document.getElementById("tabla-comparacion").innerHTML = `
    <thead><tr><th></th><th>Modelo</th><th>Siempre "a tiempo"</th></tr></thead>
    <tbody>
      <tr><td>Retrasos detectados (recall)</td><td>${pct(met.recall * 100)}</td><td>0 %</td></tr>
      <tr><td>Avisos correctos (precisión)</td><td>${pct(met.precision * 100)}</td><td>—</td></tr>
      <tr><td>F1</td><td>${met.f1.toFixed(3)}</td><td>0</td></tr>
      <tr><td>Exactitud</td><td>${pct(met.exactitud * 100)}</td><td>${pct(m.linea_base_exactitud * 100)}</td></tr>
    </tbody>`;

  document.getElementById("tabla-matriz").innerHTML = `
    <thead><tr><th></th><th>El modelo dijo "a tiempo"</th><th>El modelo dijo "retraso"</th></tr></thead>
    <tbody>
      <tr><th class="text-start">Llegó a tiempo</th><td class="table-success">${num(mc.tn)}</td><td class="table-warning">${num(mc.fp)}</td></tr>
      <tr><th class="text-start">Llegó con retraso</th><td class="table-warning">${num(mc.fn)}</td><td class="table-success">${num(mc.tp)}</td></tr>
    </tbody>`;

  const top = m.importancia.slice(0, 10);
  new Chart(document.getElementById("g-importancia"), {
    type: "bar",
    data: { labels: top.map(v => VARIABLES[v.variable] || v.variable),
            datasets: [{ data: top.map(v => v.porcentaje), backgroundColor: AZUL }] },
    options: { indexAxis: "y", maintainAspectRatio: false, plugins: { legend: { display: false } },
               scales: { x: { beginAtZero: true, title: { display: true, text: "% de importancia" } } } }
  });
}

// ---------------------------------------------------------------- 4. predicciones
async function cargarPredicciones() {
  const p = new URLSearchParams({ limite: 50 });
  const campos = { aerolinea: "f-aerolinea", origen: "f-origen", destino: "f-destino", fecha: "f-fecha", riesgo: "f-riesgo" };
  for (const [param, id] of Object.entries(campos)) {
    const v = document.getElementById(id).value.trim();
    if (v) p.set(param, v);
  }
  const cuerpo = document.getElementById("tabla-predicciones");
  cuerpo.innerHTML = `<tr><td colspan="9" class="text-muted">Buscando...</td></tr>`;
  const filas = await pedir("/api/predicciones?" + p);
  if (!filas.length) {
    cuerpo.innerHTML = `<tr><td colspan="9" class="text-muted">No hay vuelos con esos filtros.</td></tr>`;
    return;
  }
  const sino = v => v ? "Retraso" : "A tiempo";
  cuerpo.innerHTML = filas.map(v => `
    <tr><td>${fecha(v.flight_date)}</td><td>${v.airline_name || v.airline_code}</td><td>${v.flight_number}</td>
      <td>${v.origin_code} → ${v.dest_code}</td><td>${hora(v.crs_dep_time)}</td>
      <td>${pct(v.prob_retraso * 100)}</td><td>${etiquetaRiesgo(v.nivel_riesgo)}</td>
      <td>${sino(v.pred_retraso)}</td><td>${sino(v.is_delayed_15)}</td></tr>`).join("");
}

// ---------------------------------------------------------------- 5. tiempo real
let reloj = null;
async function cargarTiempoReal() {
  const filas = await pedir("/api/tiempo-real?limite=50");
  const cuerpo = document.getElementById("tabla-tiempo");
  const resumen = document.getElementById("tiempo-resumen");
  if (!filas.length) {
    resumen.textContent = "Se actualiza cada 5 segundos.";
    cuerpo.innerHTML = `<tr><td colspan="8" class="text-muted">Aún no llegan vuelos. Para simularlos: ./scripts/simular.sh 30</td></tr>`;
    return;
  }
  const lat = filas.filter(v => v.latencia_ms != null).map(v => v.latencia_ms);
  const prom = lat.length ? lat.reduce((a, b) => a + b, 0) / lat.length / 1000 : null;
  resumen.textContent = `Últimos ${filas.length} vuelos recibidos` +
    (prom != null ? ` · tiempo promedio desde que se envía hasta que se guarda: ${prom.toFixed(1)} s` : "") +
    " · se actualiza cada 5 segundos.";
  cuerpo.innerHTML = filas.map(v => `
    <tr><td>${new Date(v.recibido_en).toLocaleTimeString("es-MX")}</td><td>${v.airline_code}</td>
      <td>${v.flight_number ?? ""}</td><td>${v.origin_code} → ${v.dest_code}</td><td>${fecha(v.flight_date)}</td>
      <td>${hora(v.crs_dep_time)}</td><td>${pct(v.prob_retraso * 100)}</td><td>${etiquetaRiesgo(v.nivel_riesgo)}</td></tr>`).join("");
}

// ---------------------------------------------------------------- 6. consulta
async function consultarVuelo(e) {
  e.preventDefault();
  const val = id => document.getElementById(id).value.trim();
  const numero = id => val(id) === "" ? undefined : Number(val(id));
  const clima = { prcp_mm: numero("c-lluvia"), snow_mm: numero("c-nieve"), awnd_kmh: numero("c-viento"),
                  tmax_c: numero("c-tmax"), tmin_c: numero("c-tmin") };
  const vuelo = {
    airline_code: val("c-aerolinea").toUpperCase(), origin_code: val("c-origen").toUpperCase(),
    dest_code: val("c-destino").toUpperCase(), flight_date: val("c-fecha"),
    crs_dep_time: Number(val("c-hora").replace(":", "")), crs_elapsed_min: numero("c-duracion")
  };
  if (Object.values(clima).some(v => v !== undefined)) vuelo.clima = clima;

  const caja = document.getElementById("resultado-consulta");
  caja.innerHTML = `<h6 class="card-title">Resultado</h6><p class="text-muted">Calculando...</p>`;
  try {
    const r = await pedir("/api/predecir", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(vuelo)
    });
    caja.innerHTML = `
      <h6 class="card-title">Resultado</h6>
      <div class="prob-grande">${pct(r.prob_retraso * 100)}</div>
      <p>Probabilidad de llegar con 15 min o más de retraso · riesgo ${etiquetaRiesgo(r.nivel_riesgo)}</p>
      <p class="fw-semibold">${r.pred_retraso ? "El modelo predice que llegará con retraso." : "El modelo predice que llegará a tiempo."}</p>
      <p class="text-muted small">Vuelo ${vuelo.airline_code} ${vuelo.origin_code} → ${vuelo.dest_code},
        ${vuelo.flight_date} a las ${val("c-hora")}.</p>
      ${r.aviso ? `<div class="alert alert-warning small mb-0">${r.aviso}. La predicción es menos confiable.</div>` : ""}`;
  } catch (err) {
    caja.innerHTML = `<h6 class="card-title">Resultado</h6><div class="alert alert-danger">${err.message}</div>`;
  }
}

// ---------------------------------------------------------------- arranque
function protegido(fn) {
  return (...args) => fn(...args).catch(err => mostrarError("No se pudieron cargar los datos: " + err.message));
}

document.addEventListener("DOMContentLoaded", () => {
  protegido(cargarResumen)();
  protegido(cargarModelo)();
  protegido(cargarPredicciones)();

  document.getElementById("btn-mapa").addEventListener("shown.bs.tab", protegido(cargarMapa));
  document.getElementById("btn-tiempo").addEventListener("shown.bs.tab", () => {
    protegido(cargarTiempoReal)();
    reloj = setInterval(protegido(cargarTiempoReal), 5000);
  });
  document.getElementById("btn-tiempo").addEventListener("hidden.bs.tab", () => clearInterval(reloj));

  document.getElementById("form-filtros").addEventListener("submit", e => {
    e.preventDefault();
    protegido(cargarPredicciones)();
  });
  document.getElementById("form-consulta").addEventListener("submit", consultarVuelo);
});
