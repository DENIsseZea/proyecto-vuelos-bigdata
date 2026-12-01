// modelo.js - desempeno del modelo explicado en palabras simples
import * as api from "../api.js";
import { barras, num, pct } from "../graficas.js";

const VARIABLES = {
  origin_code: "Aeropuerto de origen", dest_code: "Aeropuerto de destino", dep_hour: "Hora de salida",
  prcp_mm: "Lluvia", airline_code: "Aerolínea", day_of_month: "Día del mes", tmax_c: "Temperatura máxima",
  tmin_c: "Temperatura mínima", day_of_week: "Día de la semana", awnd_kmh: "Viento", snow_mm: "Nieve",
  snwd_mm: "Nieve acumulada", crs_elapsed_min: "Duración programada", distance_km: "Distancia",
  origin_lat: "Latitud origen", origin_lon: "Longitud origen", dest_lat: "Latitud destino",
  dest_lon: "Longitud destino", is_weekend: "Fin de semana"
};

export async function cargar() {
  const m = await api.modelo();
  const met = m.metricas, mc = m.matriz_confusion, f = m.filas;
  const azar = (mc.tp + mc.fn) / (mc.tp + mc.fn + mc.tn + mc.fp) * 100;

  document.getElementById("modelo-descripcion").innerHTML = `
    Antes de que salga un vuelo, el modelo (LightGBM) calcula la probabilidad de que llegue con 15 minutos
    o más de retraso, usando la aerolínea, los aeropuertos, la fecha, la hora y el clima del día.
    Se entrenó con ${num(f.train)} vuelos de enero a septiembre de 2019, se ajustó con octubre y se probó con
    ${num(f.test)} vuelos de noviembre y diciembre que nunca había visto.
    Si la probabilidad es de ${Math.round(m.umbral * 100)} % o más, el modelo avisa "retraso".`;

  const kpis = [
    ["", pct(met.recall * 100), "de los retrasos reales los detectó",
     `De cada 100 vuelos que sí se retrasaron, el modelo avisó en ${Math.round(met.recall * 100)}.`],
    ["ambar", pct(met.precision * 100), "de sus avisos fueron correctos",
     `Al azar solo ${pct(azar)} de los vuelos se retrasan.`],
    ["verde", met.auc.toFixed(3), "AUC",
     "Qué tan bien separa vuelos con y sin retraso: 0.5 es adivinar y 1.0 es perfecto."]
  ];
  document.getElementById("modelo-kpis").innerHTML = kpis.map(([color, val, etq, txt]) => `
    <div class="col-md-4"><div class="kpi ${color}">
      <div class="valor">${val}</div><div class="etiqueta">${etq}</div><div class="detalle">${txt}</div>
    </div></div>`).join("");

  document.getElementById("tabla-comparacion").innerHTML = `
    <thead><tr><th></th><th>Modelo</th><th>Siempre "a tiempo"</th></tr></thead>
    <tbody>
      <tr><td>Retrasos detectados (recall)</td><td>${pct(met.recall * 100)}</td><td>0 %</td></tr>
      <tr><td>Avisos correctos (precisión)</td><td>${pct(met.precision * 100)}</td><td>—</td></tr>
      <tr><td>F1</td><td>${met.f1.toFixed(3)}</td><td>0</td></tr>
      <tr><td>Exactitud</td><td>${pct(met.exactitud * 100)}</td><td>${pct(m.linea_base_exactitud * 100)}</td></tr>
    </tbody>`;

  document.getElementById("tabla-matriz").innerHTML = `
    <thead><tr><th></th><th>Dijo "a tiempo"</th><th>Dijo "retraso"</th></tr></thead>
    <tbody>
      <tr><th class="text-start">Llegó a tiempo</th><td class="celda-bien">${num(mc.tn)}</td><td class="celda-mal">${num(mc.fp)}</td></tr>
      <tr><th class="text-start">Llegó con retraso</th><td class="celda-mal">${num(mc.fn)}</td><td class="celda-bien">${num(mc.tp)}</td></tr>
    </tbody>`;

  const top = m.importancia.slice(0, 10);
  barras("g-importancia", top.map(v => VARIABLES[v.variable] || v.variable), top.map(v => v.porcentaje), { horizontal: true });
}
