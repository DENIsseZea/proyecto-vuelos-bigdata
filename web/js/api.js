// api.js - todas las llamadas al backend (mismo servidor: http://localhost:3000)

async function pedir(ruta, opciones) {
  const res = await fetch(ruta, opciones);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || "Error " + res.status);
  return json.datos;
}

export const agregados = tipo => pedir("/api/agregados?tipo=" + tipo);
export const horaDia = () => pedir("/api/hora-dia");
export const modelo = () => pedir("/api/modelo");
export const predicciones = filtros => pedir("/api/predicciones?" + new URLSearchParams(filtros));
export const tiempoReal = () => pedir("/api/tiempo-real?limite=50");
export const vuelosActivos = filtros => pedir("/api/vuelos-activos?" + new URLSearchParams(filtros));

export const predecir = vuelo => pedir("/api/predecir", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(vuelo)
});
