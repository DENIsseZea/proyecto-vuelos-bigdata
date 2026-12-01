// resumen.js - indicadores y graficas generales
import * as api from "../api.js";
import { barras, mapaCalor, num, pct } from "../graficas.js";

const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const CLIMAS = { seco: "Seco", lluvia: "Lluvia", nieve: "Nieve", sin_dato: "Sin dato" };

export async function cargar() {
  const [anio, horas, dias, meses, climas, aerolineas, aeropuertos] = await Promise.all(
    ["por_anio", "por_hora", "por_dia", "por_mes", "por_clima", "aerolineas", "aeropuertos"].map(api.agregados));

  const total = anio[0] ? anio[0].vuelos : 0;
  const conRetraso = meses.reduce((s, m) => s + m.vuelos * m.pct_retraso / 100, 0);
  const kpis = [
    ["", num(total), "Vuelos analizados", "Todo 2019, EE. UU."],
    ["ambar", pct(conRetraso / total * 100), "Llegaron con 15 min o más de retraso", "Línea base: " + pct(100 - conRetraso / total * 100) + " a tiempo"],
    ["verde", aerolineas.length, "Aerolíneas", "Con al menos 1,000 vuelos"],
    ["coral", aeropuertos.length, "Aeropuertos de origen", "Con al menos 1,000 vuelos"]
  ];
  document.getElementById("kpis").innerHTML = kpis.map(([color, valor, etq, det]) => `
    <div class="col-6 col-lg-3"><div class="kpi ${color}">
      <div class="valor">${valor}</div><div class="etiqueta">${etq}</div><div class="detalle">${det}</div>
    </div></div>`).join("");

  mapaCalor("g-calor", await api.horaDia(), DIAS);

  horas.sort((a, b) => a.dep_hour - b.dep_hour);
  barras("g-hora", horas.map(h => h.dep_hour + ":00"), horas.map(h => h.pct_retraso));
  meses.sort((a, b) => a.month - b.month);
  barras("g-mes", meses.map(m => MESES[m.month - 1]), meses.map(m => m.pct_retraso));
  barras("g-clima", climas.map(c => CLIMAS[c.clima] || c.clima), climas.map(c => c.pct_retraso));
  dias.sort((a, b) => a.day_of_week - b.day_of_week);
  barras("g-dia", dias.map(d => DIAS[d.day_of_week - 1]), dias.map(d => d.pct_retraso));
  aerolineas.sort((a, b) => b.pct_retraso - a.pct_retraso);
  barras("g-aerolineas", aerolineas.map(a => a.nombre), aerolineas.map(a => a.pct_retraso), { horizontal: true });
}
