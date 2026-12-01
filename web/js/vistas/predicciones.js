// predicciones.js - tabla de predicciones con filtros
import * as api from "../api.js";
import { fecha, hora, pct, riesgo } from "../graficas.js";

const CAMPOS = { aerolinea: "f-aerolinea", origen: "f-origen", destino: "f-destino", fecha: "f-fecha", riesgo: "f-riesgo" };

async function buscar() {
  const filtros = { limite: 50 };
  for (const [param, id] of Object.entries(CAMPOS)) {
    const v = document.getElementById(id).value.trim();
    if (v) filtros[param] = v;
  }
  const cuerpo = document.getElementById("tabla-predicciones");
  cuerpo.innerHTML = `<tr><td colspan="9" class="nota">Buscando...</td></tr>`;
  const filas = await api.predicciones(filtros);
  if (!filas.length) {
    cuerpo.innerHTML = `<tr><td colspan="9" class="nota">No hay vuelos con esos filtros.</td></tr>`;
    return;
  }
  const texto = v => v ? "Retraso" : "A tiempo";
  cuerpo.innerHTML = filas.map(v => `
    <tr><td>${fecha(v.flight_date)}</td><td>${v.airline_name || v.airline_code}</td><td>${v.flight_number}</td>
      <td>${v.origin_code} → ${v.dest_code}</td><td>${hora(v.crs_dep_time)}</td>
      <td>${pct(v.prob_retraso * 100)}</td><td>${riesgo(v.nivel_riesgo)}</td>
      <td>${texto(v.pred_retraso)}</td><td>${texto(v.is_delayed_15)}</td></tr>`).join("");
}

export async function cargar(mostrarError) {
  document.getElementById("form-filtros").addEventListener("submit", e => {
    e.preventDefault();
    buscar().catch(err => mostrarError(err.message));
  });
  await buscar();
}
