// main.js - arranque: cada pestana carga su vista la primera vez que se abre
import { redimensionar } from "./graficas.js";
import * as resumen from "./vistas/resumen.js";
import * as mapa from "./vistas/mapa.js";
import * as modelo from "./vistas/modelo.js";
import * as predicciones from "./vistas/predicciones.js";
import * as tiempo from "./vistas/tiempo-real.js";
import * as vuelosActivos from "./vistas/vuelos-activos.js";
import * as consulta from "./vistas/consulta.js";

const VISTAS = { resumen, mapa, modelo, predicciones, tiempo, vuelosActivos, consulta };
const cargadas = new Set();

function mostrarError(msg) {
  const caja = document.getElementById("error");
  caja.textContent = "No se pudieron cargar los datos: " + msg;
  caja.classList.remove("d-none");
}

function abrir(nombre) {
  if (cargadas.has(nombre)) return redimensionar();
  cargadas.add(nombre);
  VISTAS[nombre].cargar(mostrarError).catch(err => mostrarError(err.message));
}

document.querySelectorAll("[data-vista]").forEach(boton =>
  boton.addEventListener("shown.bs.tab", () => abrir(boton.dataset.vista)));
abrir("resumen");
