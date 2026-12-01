// tiempo-real.js - vuelos que llegan por Kinesis (se actualiza cada 5 s)
import * as api from "../api.js";
import { fecha, hora, pct, riesgo } from "../graficas.js";

async function actualizar() {
  const filas = await api.tiempoReal();
  const cuerpo = document.getElementById("tabla-tiempo");
  const resumen = document.getElementById("tiempo-resumen");
  if (!filas.length) {
    cuerpo.innerHTML = `<tr><td colspan="8" class="nota">Aún no llegan vuelos. Para simularlos: ./scripts/simular.sh 30</td></tr>`;
    return;
  }
  const lat = filas.filter(v => v.latencia_ms != null).map(v => v.latencia_ms);
  const prom = lat.length ? lat.reduce((a, b) => a + b, 0) / lat.length / 1000 : null;
  resumen.textContent = `Kinesis → API de predicción → MongoDB · últimos ${filas.length} vuelos` +
    (prom != null ? ` · tardan en promedio ${prom.toFixed(1)} s desde que se envían hasta que se guardan` : "") +
    " · se actualiza cada 5 segundos.";
  cuerpo.innerHTML = filas.map(v => `
    <tr><td>${new Date(v.recibido_en).toLocaleTimeString("es-MX")}</td><td>${v.airline_code}</td>
      <td>${v.flight_number ?? ""}</td><td>${v.origin_code} → ${v.dest_code}</td><td>${fecha(v.flight_date)}</td>
      <td>${hora(v.crs_dep_time)}</td><td>${pct(v.prob_retraso * 100)}</td><td>${riesgo(v.nivel_riesgo)}</td></tr>`).join("");
}

export async function cargar(mostrarError) {
  setInterval(() => {
    // solo se actualiza si la pestana esta visible
    if (document.getElementById("tab-tiempo").classList.contains("active")) actualizar().catch(err => mostrarError(err.message));
  }, 5000);
  await actualizar();
}
