// vuelos-activos.js - seguimiento global de vuelos activos con AirLabs
import * as api from "../api.js";

const ACTUALIZACION_MS = 60_000;
const MAX_FILAS = 100;
const MAX_MARCADORES = 1500;

let mapa;
let marcadores;
let consultando = false;

function escapar(valor) {
  return String(valor ?? "—").replace(/[&<>"']/g, caracter => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[caracter]);
}

function horaLocal(timestamp) {
  const segundos = Number(timestamp);
  return Number.isFinite(segundos) && segundos > 0
    ? new Date(segundos * 1000).toLocaleTimeString("es-MX")
    : "—";
}

function textoVuelo(vuelo) {
  return vuelo.flight_iata || vuelo.flight_icao || vuelo.flight_number || vuelo.hex || "Sin identificador";
}

function dibujarMapa(vuelos) {
  marcadores.clearLayers();
  let posiciones = 0;

  for (const vuelo of vuelos) {
    if (posiciones >= MAX_MARCADORES) break;
    if (vuelo.lat == null || vuelo.lng == null) continue;
    const lat = Number(vuelo.lat);
    const lng = Number(vuelo.lng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) continue;

    const ruta = `${vuelo.dep_iata || "?"} → ${vuelo.arr_iata || "?"}`;
    L.circleMarker([lat, lng], {
      radius: 4,
      color: "#fff",
      weight: 1,
      fillColor: "#2E86DE",
      fillOpacity: 0.9
    }).bindTooltip(
      `<strong>${escapar(textoVuelo(vuelo))}</strong><br>${escapar(ruta)}<br>${escapar(vuelo.status)}`
    ).addTo(marcadores);
    posiciones++;
  }

  return posiciones;
}

function dibujarTabla(vuelos) {
  const cuerpo = document.getElementById("tabla-vuelos-activos");
  if (!vuelos.length) {
    cuerpo.innerHTML = '<tr><td colspan="8" class="nota">AirLabs no reportó vuelos para estos filtros.</td></tr>';
    return;
  }

  cuerpo.innerHTML = vuelos.slice(0, MAX_FILAS).map(vuelo => `
    <tr>
      <td>${escapar(textoVuelo(vuelo))}</td>
      <td>${escapar(vuelo.airline_iata)}</td>
      <td>${escapar(vuelo.dep_iata)} → ${escapar(vuelo.arr_iata)}</td>
      <td>${escapar(vuelo.status)}</td>
      <td>${vuelo.alt == null ? "—" : `${escapar(vuelo.alt)} m`}</td>
      <td>${vuelo.speed == null ? "—" : `${escapar(vuelo.speed)} km/h`}</td>
      <td>${vuelo.dir == null ? "—" : `${escapar(vuelo.dir)}°`}</td>
      <td>${escapar(horaLocal(vuelo.updated))}</td>
    </tr>`).join("");
}

function filtrosActuales() {
  const campos = {
    flight_iata: "airlabs-vuelo",
    airline_iata: "airlabs-aerolinea",
    dep_iata: "airlabs-origen",
    arr_iata: "airlabs-destino"
  };
  return Object.fromEntries(Object.entries(campos)
    .map(([parametro, id]) => [parametro, document.getElementById(id).value.trim().toUpperCase()])
    .filter(([, valor]) => valor));
}

async function actualizar() {
  if (consultando) return;
  consultando = true;
  const estado = document.getElementById("airlabs-estado");
  const error = document.getElementById("airlabs-error");
  const boton = document.getElementById("airlabs-actualizar");
  boton.disabled = true;
  estado.textContent = "Consultando vuelos activos…";

  try {
    const datos = await api.vuelosActivos(filtrosActuales());
    const vuelos = datos.vuelos;
    const posiciones = dibujarMapa(vuelos);
    dibujarTabla(vuelos);
    estado.textContent = `${vuelos.length.toLocaleString("es-MX")} vuelos recibidos · ${posiciones.toLocaleString("es-MX")} posiciones en el mapa (máximo ${MAX_MARCADORES.toLocaleString("es-MX")})` +
      ` · consultado ${new Date(datos.consultado_en).toLocaleTimeString("es-MX")}` +
      ` · actualización automática cada ${ACTUALIZACION_MS / 1000} s`;
    error.textContent = "";
    error.classList.add("d-none");
    mapa.invalidateSize();
  } catch (err) {
    error.textContent = err.message;
    error.classList.remove("d-none");
    estado.textContent = "No se pudo actualizar la información de AirLabs.";
  } finally {
    consultando = false;
    boton.disabled = false;
  }
}

export async function cargar() {
  mapa = L.map("mapa-vuelos-activos", { preferCanvas: true }).setView([18, 0], 2);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "© OpenStreetMap",
    maxZoom: 18
  }).addTo(mapa);
  marcadores = L.layerGroup().addTo(mapa);

  const formulario = document.getElementById("form-vuelos-activos");
  formulario.addEventListener("submit", evento => {
    evento.preventDefault();
    actualizar();
  });
  formulario.addEventListener("reset", () => setTimeout(actualizar, 0));
  document.getElementById("airlabs-actualizar").addEventListener("click", actualizar);

  setInterval(() => {
    if (document.getElementById("tab-vuelos-activos").classList.contains("active")) actualizar();
  }, ACTUALIZACION_MS);
  await actualizar();
}
