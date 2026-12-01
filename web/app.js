// Lógica principal del dashboard: mapa, gráficas, modelo, filtros y tiempo real
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const CLIMA = { seco: "Seco", lluvia: "Lluvia", nieve: "Nieve", sin_dato: "Sin dato" };
const NOMBRES_VAR = {
  dep_hour: "Hora de salida",
  airline_code: "Aerolínea",
  origin_code: "Aeropuerto origen",
  dest_code: "Aeropuerto destino",
  prcp_mm: "Precipitación (mm)",
  crs_elapsed_min: "Duración prog. (min)",
  day_of_month: "Día del mes",
  awnd_kmh: "Velocidad viento (km/h)",
  distance_km: "Distancia (km)",
  tmax_c: "Temp. máxima (°C)",
  tmin_c: "Temp. mínima (°C)",
  snow_mm: "Nieve caída (mm)",
  snwd_mm: "Nieve acumulada (mm)",
  day_of_week: "Día de la semana",
  is_weekend: "Es fin de semana"
};

// Paleta otoñal: verde bosque -> ámbar calabaza -> rojo arce
const PARADAS = [[45, 122, 94], [217, 138, 43], [184, 59, 43]];
const graficas = {};
let mapa = null;
let capaAero = null;
let capaRutas = null;
let timerTiempoReal = null;
let pausadoTR = false;

function colorRiesgo(pct) {
  const t = Math.max(0, Math.min(1, (pct - 10) / 20));
  const i = t < 0.5 ? 0 : 1;
  const u = t < 0.5 ? t * 2 : (t - 0.5) * 2;
  return "rgb(" + PARADAS[i].map((a, k) => Math.round(a + (PARADAS[i + 1][k] - a) * u)).join(",") + ")";
}

const fmt = n => Number(n).toLocaleString("es-MX");
const fmtHora = hhmm => {
  const s = String(hhmm).padStart(4, "0");
  return `${s.slice(0, 2)}:${s.slice(2)}`;
};

function mostrarError(msg) {
  const banner = document.getElementById("errorBanner");
  if (!msg) {
    banner.style.display = "none";
    return;
  }
  banner.textContent = msg;
  banner.style.display = "block";
}

function actualizarPanelTiempos() {
  const tiempos = Api.obtenerTiempos();
  const cont = document.getElementById("tiemposLista");
  cont.innerHTML = Object.values(tiempos)
    .map(t => `<span class="tiempo-chip"><b>${t.ruta}</b>: ${t.ms} ms (${t.origen})</span>`)
    .join("");
}

function dibujarBarras(idCanvas, etiquetas, valores, opciones = {}) {
  if (graficas[idCanvas]) graficas[idCanvas].destroy();
  const horizontal = Boolean(opciones.horizontal);
  const sufijo = opciones.sufijo || " %";
  const colorFijo = opciones.colorFijo || null;

  graficas[idCanvas] = new Chart(document.getElementById(idCanvas), {
    type: "bar",
    data: {
      labels: etiquetas,
      datasets: [{
        data: valores,
        backgroundColor: colorFijo ? colorFijo : valores.map(colorRiesgo),
        borderRadius: 4
      }]
    },
    options: {
      indexAxis: horizontal ? "y" : "x",
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => `${ctx.parsed[horizontal ? "x" : "y"]}${sufijo}`
          }
        }
      },
      scales: {
        [horizontal ? "x" : "y"]: {
          beginAtZero: true,
          grid: { color: "#ece3d5" },
          title: { display: true, text: opciones.eje || "% vuelos con retraso >= 15 min" }
        },
        [horizontal ? "y" : "x"]: {
          grid: { display: false }
        }
      }
    }
  });
}

// 1. Mapa Leaflet
function inicializarMapa() {
  if (mapa) return;
  mapa = L.map("map").setView([38.5, -96], 4);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 10,
    attribution: "© OpenStreetMap"
  }).addTo(mapa);

  const bA = document.getElementById("bAero");
  const bR = document.getElementById("bRutas");

  function alternarCapa(verRutas) {
    bA.setAttribute("aria-pressed", String(!verRutas));
    bR.setAttribute("aria-pressed", String(verRutas));
    if (verRutas) {
      if (capaAero) mapa.removeLayer(capaAero);
      if (capaRutas) capaRutas.addTo(mapa);
    } else {
      if (capaRutas) mapa.removeLayer(capaRutas);
      if (capaAero) capaAero.addTo(mapa);
    }
  }

  bA.onclick = () => alternarCapa(false);
  bR.onclick = () => alternarCapa(true);
}

function pintarMapa(aeropuertos, rutas) {
  inicializarMapa();
  if (capaAero) mapa.removeLayer(capaAero);
  if (capaRutas) mapa.removeLayer(capaRutas);

  capaAero = L.layerGroup(
    aeropuertos.map(a =>
      L.circleMarker([a.lat, a.lon], {
        radius: 4 + Math.sqrt(a.vuelos) / 40,
        color: "#1b2a4a",
        weight: 1,
        fillColor: colorRiesgo(a.pct_retraso),
        fillOpacity: 0.85
      }).bindTooltip(`<b>${a.origin_code}</b><br>${a.pct_retraso} % retraso (${fmt(a.vuelos)} vuelos)`)
    )
  ).addTo(mapa);

  const topRutas = rutas.slice().sort((a, b) => b.pct_retraso - a.pct_retraso).slice(0, 50);
  capaRutas = L.layerGroup(
    topRutas.map(r =>
      L.polyline([[r.olat, r.olon], [r.dlat, r.dlon]], {
        color: colorRiesgo(r.pct_retraso),
        weight: 2.5,
        opacity: 0.8
      }).bindTooltip(`<b>${r.origin_code} → ${r.dest_code}</b><br>${r.pct_retraso} % retraso (${fmt(r.vuelos)} vuelos)`)
    )
  );

  document.getElementById("bAero").setAttribute("aria-pressed", "true");
  document.getElementById("bRutas").setAttribute("aria-pressed", "false");
}

// 2. Gráficas exploratorias y de riesgo
function pintarGraficas(aerolineas, aeropuertos, dias, extra) {
  const diasOrd = dias.slice().sort((a, b) => a.day_of_week - b.day_of_week);
  dibujarBarras("cDia", diasOrd.map(d => DIAS[d.day_of_week - 1]), diasOrd.map(d => d.pct_retraso));

  const top15Aero = aeropuertos
    .filter(a => a.vuelos >= 5000)
    .sort((a, b) => b.pct_retraso - a.pct_retraso)
    .slice(0, 15);
  dibujarBarras("cTopAero", top15Aero.map(a => a.origin_code), top15Aero.map(a => a.pct_retraso), { horizontal: true });

  const horasOrd = (extra.hora || []).slice().sort((a, b) => a.dep_hour - b.dep_hour);
  dibujarBarras("cHora", horasOrd.map(h => `${h.dep_hour}:00`), horasOrd.map(h => h.pct_retraso));

  const climas = extra.clima || [];
  dibujarBarras("cClima", climas.map(c => CLIMA[c.clima] || c.clima), climas.map(c => c.pct_retraso));

  const aeroOrd = aerolineas.slice().sort((a, b) => b.pct_retraso - a.pct_retraso);
  dibujarBarras(
    "cAero",
    aeroOrd.map(a => `${a.airline_code} · ${a.nombre || ""}`.trim()),
    aeroOrd.map(a => a.pct_retraso),
    { horizontal: true }
  );
}

// 3. Desempeño del modelo LightGBM
// en MongoDB "filas" viene como {train, valid, test}; en los datos de ejemplo es un numero
const totalFilas = f => typeof f === "object" && f ? Object.values(f).reduce((a, b) => a + b, 0) : (f || 0);

function pintarModelo(modelo) {
  const m = modelo.metricas || {};
  const base = modelo.linea_base_exactitud || 0.822;
  document.getElementById("descModelo").textContent =
    `${modelo.nombre || "LightGBM"} · Entrenado con ${fmt(totalFilas(modelo.filas))} vuelos · Umbral ${modelo.umbral || 0.49}`;

  document.getElementById("kpiModelo").innerHTML = `
    <div class="kpi"><div class="lbl">AUC-ROC</div><div class="val">${Number(m.auc || 0).toFixed(3)}</div><div class="sub-kpi">Poder discriminante</div></div>
    <div class="kpi"><div class="lbl">Recall (Sensibilidad)</div><div class="val">${(Number(m.recall || 0) * 100).toFixed(1)}%</div><div class="sub-kpi">Retrasos detectados</div></div>
    <div class="kpi"><div class="lbl">Precisión</div><div class="val">${(Number(m.precision || 0) * 100).toFixed(1)}%</div><div class="sub-kpi">Aciertos en alerta</div></div>
    <div class="kpi"><div class="lbl">F1-Score vs Base</div><div class="val">${Number(m.f1 || 0).toFixed(3)}</div><div class="sub-kpi">Base "a tiempo": F1 = 0 (Acc ${(base * 100).toFixed(1)}%)</div></div>
  `;

  const mc = modelo.matriz_confusion || { tn: 0, fp: 0, fn: 0, tp: 0 };
  document.getElementById("matrizConfusion").innerHTML = `
    <table class="matriz">
      <thead>
        <tr>
          <th>Real \\ Predicción</th>
          <th>A tiempo (0)</th>
          <th>Retraso ≥ 15m (1)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th>Real: A tiempo (0)</th>
          <td class="celda-ok">TN: ${fmt(mc.tn)}</td>
          <td class="celda-err">FP: ${fmt(mc.fp)}</td>
        </tr>
        <tr>
          <th>Real: Retraso (1)</th>
          <td class="celda-err">FN: ${fmt(mc.fn)}</td>
          <td class="celda-ok">TP: ${fmt(mc.tp)}</td>
        </tr>
      </tbody>
    </table>
  `;

  const imp = (modelo.importancia || []).slice(0, 12);
  dibujarBarras(
    "cImportancia",
    imp.map(x => NOMBRES_VAR[x.variable] || x.variable),
    imp.map(x => x.porcentaje),
    { horizontal: true, sufijo: " %", eje: "Importancia relativa (%)", colorFijo: "#3b6e8c" }
  );
}

// 4. Tabla de predicciones
async function cargarPredicciones() {
  const filtros = {
    aerolinea: document.getElementById("fAerolinea").value.trim(),
    origen: document.getElementById("fOrigen").value.trim(),
    destino: document.getElementById("fDestino").value.trim(),
    fecha: document.getElementById("fFecha").value,
    riesgo: document.getElementById("fRiesgo").value,
    limite: 30
  };

  const { lista, ms } = await Api.obtenerPredicciones(filtros);
  document.getElementById("msPredicciones").textContent = `${ms} ms`;
  actualizarPanelTiempos();

  const tbody = document.getElementById("tbodyPredicciones");
  if (!lista.length) {
    tbody.innerHTML = `<tr><td colspan="9">Sin vuelos para los filtros seleccionados.</td></tr>`;
    return;
  }

  tbody.innerHTML = lista.map(p => {
    const fecha = String(p.flight_date || "").slice(0, 10);
    const ruta = p.route || `${p.origin_code}-${p.dest_code}`;
    const probPct = `${(Number(p.prob_retraso) * 100).toFixed(1)} %`;
    const predTxt = p.pred_retraso === 1 ? "Retraso" : "A tiempo";
    const realTxt = p.is_delayed_15 === undefined || p.is_delayed_15 === null
      ? "—"
      : p.is_delayed_15 === 1 ? "Retraso" : "A tiempo";

    return `
      <tr>
        <td>${fecha}</td>
        <td><span class="iata">${p.airline_code}</span> ${p.airline_name || ""}</td>
        <td class="iata">#${p.flight_number || "—"}</td>
        <td class="iata">${ruta}</td>
        <td>${fmtHora(p.crs_dep_time)}</td>
        <td><strong>${probPct}</strong></td>
        <td>${predTxt}</td>
        <td>${realTxt}</td>
        <td><span class="pill ${p.nivel_riesgo}">${p.nivel_riesgo}</span></td>
      </tr>
    `;
  }).join("");
}

// 5. Flujo en tiempo real (cada 5 segundos)
async function actualizarTiempoReal() {
  try {
    const { lista, ms } = await Api.obtenerTiempoReal(20);
    document.getElementById("msTiempoReal").textContent = `${ms} ms`;
    actualizarPanelTiempos();

    const tbody = document.getElementById("tbodyTiempoReal");
    if (!lista.length) {
      tbody.innerHTML = `<tr><td colspan="8">Aún no hay eventos en la colección tiempo_real.</td></tr>`;
      return;
    }

    tbody.innerHTML = lista.map(ev => {
      const horaRec = ev.recibido_en ? new Date(ev.recibido_en).toLocaleTimeString("es-MX") : "—";
      const probPct = `${(Number(ev.prob_retraso) * 100).toFixed(1)} %`;
      return `
        <tr>
          <td>${horaRec}</td>
          <td class="iata">${ev.airline_code}</td>
          <td class="iata">#${ev.flight_number || "—"}</td>
          <td class="iata">${ev.origin_code} → ${ev.dest_code}</td>
          <td>${fmtHora(ev.crs_dep_time)}</td>
          <td><strong>${probPct}</strong></td>
          <td><span class="pill ${ev.nivel_riesgo}">${ev.nivel_riesgo}</span></td>
          <td>${ev.latencia_ms !== undefined ? ev.latencia_ms + " ms" : "—"}</td>
        </tr>
      `;
    }).join("");
  } catch (err) {
    document.getElementById("estadoTR").textContent = `Error al consultar tiempo real: ${err.message}`;
  }
}

function iniciarPollingTiempoReal() {
  if (timerTiempoReal) clearInterval(timerTiempoReal);
  actualizarTiempoReal();
  timerTiempoReal = setInterval(() => {
    if (!pausadoTR) actualizarTiempoReal();
  }, CONFIG.INTERVALO_TIEMPO_REAL_MS);
}

// Carga completa del dashboard
async function cargarTodo() {
  mostrarError(null);
  document.getElementById("estadoConexion").textContent =
    CONFIG.MODO === "backend"
      ? `Modo actual: Backend Express (${CONFIG.BACKEND_URL})`
      : "Modo actual: Local (archivos web/datos/*.jsonl)";

  try {
    const [aeroRes, rutasRes, lineasRes, diaRes, modeloRes, extra] = await Promise.all([
      Api.obtenerAeropuertos(),
      Api.obtenerRutas(50),
      Api.obtenerAerolineas(),
      Api.obtenerRiesgoPorDia(),
      Api.obtenerModelo(),
      Api.obtenerAgregadosExtra()
    ]);

    const totalVuelos = (extra.mes || []).reduce((s, r) => s + r.vuelos, 0) ||
      lineasRes.lista.reduce((s, r) => s + r.vuelos, 0);
    const tasaGlobal = totalVuelos > 0
      ? (lineasRes.lista.reduce((s, r) => s + r.vuelos * r.pct_retraso, 0) / totalVuelos)
      : 17.8;

    document.getElementById("titular").textContent =
      `${tasaGlobal.toFixed(1)} % de los vuelos registró retraso de 15 min o más`;
    document.getElementById("sub").textContent =
      `Monitoreo sobre ${fmt(totalVuelos)} vuelos comerciales en EE. UU. cruzados con reportes meteorológicos diarios NOAA. ` +
      `Línea base "siempre a tiempo": ${(100 - tasaGlobal).toFixed(1)} % de exactitud.`;

    document.getElementById("msMapa").textContent = `${aeroRes.ms + rutasRes.ms} ms`;
    document.getElementById("msGraficas").textContent = `${lineasRes.ms + diaRes.ms} ms`;
    document.getElementById("msModelo").textContent = `${modeloRes.ms} ms`;

    pintarMapa(aeroRes.lista, rutasRes.lista);
    pintarGraficas(lineasRes.lista, aeroRes.lista, diaRes.lista, extra);
    pintarModelo(modeloRes.modelo);
    await cargarPredicciones();
    iniciarPollingTiempoReal();
    actualizarPanelTiempos();
  } catch (err) {
    mostrarError(`No se pudieron cargar los datos (${CONFIG.MODO}): ${err.message}`);
  }
}

// Eventos de interfaz
document.addEventListener("DOMContentLoaded", () => {
  const btnLocal = document.getElementById("btnModoLocal");
  const btnBackend = document.getElementById("btnModoBackend");

  function cambiarModo(nuevoModo) {
    CONFIG.MODO = nuevoModo;
    btnLocal.setAttribute("aria-pressed", String(nuevoModo === "local"));
    btnBackend.setAttribute("aria-pressed", String(nuevoModo === "backend"));
    cargarTodo();
  }

  btnLocal.onclick = () => cambiarModo("local");
  btnBackend.onclick = () => cambiarModo("backend");

  document.getElementById("formFiltros").onsubmit = e => {
    e.preventDefault();
    cargarPredicciones();
  };

  document.getElementById("btnLimpiarFiltros").onclick = () => {
    document.getElementById("formFiltros").reset();
    cargarPredicciones();
  };

  const btnPausar = document.getElementById("btnPausarTR");
  btnPausar.onclick = () => {
    pausadoTR = !pausadoTR;
    btnPausar.setAttribute("aria-pressed", String(pausadoTR));
    btnPausar.textContent = pausadoTR ? "Reanudar actualización" : "Pausar actualización (5s)";
    document.getElementById("estadoTR").textContent = pausadoTR
      ? "Actualización pausada."
      : "Actualizando cada 5 segundos…";
  };

  document.getElementById("formPredecir").onsubmit = async e => {
    e.preventDefault();
    const caja = document.getElementById("resultadoPred");
    caja.style.display = "block";
    caja.textContent = "Consultando modelo predictivo…";

    const payload = {
      airline_code: document.getElementById("pAero").value.trim().toUpperCase(),
      origin_code: document.getElementById("pOrigen").value.trim().toUpperCase(),
      dest_code: document.getElementById("pDestino").value.trim().toUpperCase(),
      flight_date: document.getElementById("pFecha").value,
      crs_dep_time: Number(document.getElementById("pHora").value),
      crs_elapsed_min: Number(document.getElementById("pDuracion").value),
      flight_number: 1234,
      clima: {
        prcp_mm: Number(document.getElementById("pLluvia").value || 0),
        snow_mm: 0,
        snwd_mm: 0,
        tmax_c: 12.0,
        tmin_c: 4.0,
        awnd_kmh: Number(document.getElementById("pViento").value || 0)
      }
    };

    try {
      const { resultado, ms } = await Api.predecirVuelo(payload);
      document.getElementById("msPredecir").textContent = `${ms} ms`;
      actualizarPanelTiempos();
      const pct = (Number(resultado.prob_retraso) * 100).toFixed(1);
      caja.innerHTML = `
        <strong>Resultado para ${payload.airline_code} (${payload.origin_code} → ${payload.dest_code}):</strong>
        Probabilidad de retraso: <strong>${pct} %</strong> ·
        Clasificación: <strong>${resultado.pred_retraso === 1 ? "Con retraso (>= 15 min)" : "A tiempo"}</strong> ·
        Riesgo: <span class="pill ${resultado.nivel_riesgo}">${resultado.nivel_riesgo}</span>
      `;
    } catch (err) {
      caja.textContent = `Error al consultar la API (:8000): ${err.message}`;
    }
  };

  cargarTodo();
});