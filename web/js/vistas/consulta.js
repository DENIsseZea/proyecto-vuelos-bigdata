// consulta.js - predecir un vuelo nuevo con la API de prediccion (a traves del backend)
import * as api from "../api.js";
import { medidorProbabilidad, riesgo } from "../graficas.js";

const valor = id => document.getElementById(id).value.trim();
const numero = id => valor(id) === "" ? undefined : Number(valor(id));

async function consultar(e) {
  e.preventDefault();
  const vuelo = {
    airline_code: valor("c-aerolinea").toUpperCase(), origin_code: valor("c-origen").toUpperCase(),
    dest_code: valor("c-destino").toUpperCase(), flight_date: valor("c-fecha"),
    crs_dep_time: Number(valor("c-hora").replace(":", "")), crs_elapsed_min: numero("c-duracion")
  };
  const clima = { prcp_mm: numero("c-lluvia"), snow_mm: numero("c-nieve"), awnd_kmh: numero("c-viento"),
                  tmax_c: numero("c-tmax"), tmin_c: numero("c-tmin") };
  if (Object.values(clima).some(v => v !== undefined)) vuelo.clima = clima;

  const caja = document.getElementById("resultado-consulta");
  caja.innerHTML = `<p class="nota text-center">Calculando...</p>`;
  try {
    const r = await api.predecir(vuelo);
    medidorProbabilidad("g-medidor", r.prob_retraso);
    caja.innerHTML = `
      <div class="resultado-texto">
        <p class="mb-1">Probabilidad de llegar con 15 min o más de retraso · riesgo ${riesgo(r.nivel_riesgo)}</p>
        <p class="decision">${r.pred_retraso ? "El modelo predice que llegará con retraso." : "El modelo predice que llegará a tiempo."}</p>
        <p class="nota">${vuelo.airline_code} ${vuelo.origin_code} → ${vuelo.dest_code} · ${vuelo.flight_date} · ${valor("c-hora")}</p>
        ${r.aviso ? `<div class="alert alert-warning small mb-0">${r.aviso}. La predicción es menos confiable.</div>` : ""}
      </div>`;
  } catch (err) {
    caja.innerHTML = `<div class="alert alert-danger">${err.message}</div>`;
  }
}

export async function cargar() {
  document.getElementById("form-consulta").addEventListener("submit", consultar);
}
