// mapa.js - aeropuertos y rutas con mas retraso (Leaflet)
import * as api from "../api.js";
import { colorRetraso, num, pct } from "../graficas.js";

export async function cargar() {
  const mapa = L.map("mapa", { zoomControl: true }).setView([39, -97], 4);
  // mapa base claro y minimalista
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "© OpenStreetMap", maxZoom: 18
  }).addTo(mapa);

  const [aeropuertos, rutas] = await Promise.all([api.agregados("aeropuertos"), api.agregados("rutas")]);

  rutas.sort((a, b) => b.pct_retraso - a.pct_retraso).slice(0, 20).forEach(r => {
    L.polyline([[r.olat, r.olon], [r.dlat, r.dlon]], { color: colorRetraso(r.pct_retraso), weight: 2, opacity: 0.75 })
      .bindTooltip(`${r.origin_code} → ${r.dest_code}<br>${pct(r.pct_retraso)} con retraso (${num(r.vuelos)} vuelos)`)
      .addTo(mapa);
  });
  aeropuertos.filter(a => a.lat != null).forEach(a => {
    L.circleMarker([a.lat, a.lon], {
      radius: 3 + Math.sqrt(a.vuelos) / 45, color: "#fff", weight: 1,
      fillColor: colorRetraso(a.pct_retraso), fillOpacity: 0.9
    }).bindTooltip(`${a.origin_code}<br>${pct(a.pct_retraso)} con retraso (${num(a.vuelos)} vuelos)`)
      .addTo(mapa);
  });
}
