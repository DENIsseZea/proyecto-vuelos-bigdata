// Capa de acceso a datos: alterna entre archivos locales y backend Express (puerto 3000)
const Api = (() => {
  const tiempos = {};

  async function leerJsonl(nombre) {
    const res = await fetch(`datos/${nombre}.jsonl`);
    if (!res.ok) throw new Error(`No se pudo leer datos/${nombre}.jsonl`);
    const texto = (await res.text()).trim();
    if (!texto) return [];
    return texto.split("\n").map(linea => JSON.parse(linea));
  }

  function extraerLista(json) {
    if (Array.isArray(json)) return json;
    return json.datos || json.data || json.resultados || json.items || [];
  }

  async function consultar(clave, rutaApi, fnLocal, soloLocal = false) {
    const inicio = performance.now();

    if (CONFIG.MODO === "backend" && !soloLocal) {
      const url = `${CONFIG.BACKEND_URL}${rutaApi}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Error HTTP ${res.status} en ${rutaApi}`);
      const json = await res.json();
      const ms = json.ms !== undefined ? json.ms : Math.round(performance.now() - inicio);
      tiempos[clave] = { ruta: rutaApi, ms, origen: "backend" };
      return { datos: json, ms };
    }

    const datos = await fnLocal();
    const ms = Math.max(1, Math.round(performance.now() - inicio));
    tiempos[clave] = { ruta: rutaApi, ms, origen: "local" };
    return { datos, ms };
  }

  return {
    obtenerTiempos: () => ({ ...tiempos }),

    async obtenerModelo() {
      const r = await consultar("modelo", "/api/modelo", () => DATOS_MOCK.modelo);
      const doc = r.datos.datos || r.datos.modelo || r.datos.data || r.datos;
      return { modelo: doc, ms: r.ms };
    },

    async obtenerAerolineas() {
      const r = await consultar("aerolineas", "/api/aerolineas", () => leerJsonl("aerolineas"), true);
      return { lista: extraerLista(r.datos), ms: r.ms };
    },

    async obtenerAeropuertos() {
      const r = await consultar("aeropuertos", "/api/aeropuertos", () => leerJsonl("aeropuertos"), true);
      return { lista: extraerLista(r.datos), ms: r.ms };
    },

    async obtenerRutas(limite = 50) {
      const r = await consultar("rutas", `/api/rutas?limite=${limite}`, async () => {
        const todas = await leerJsonl("rutas");
        return todas.sort((a, b) => b.pct_retraso - a.pct_retraso).slice(0, limite);
      }, true);
      return { lista: extraerLista(r.datos), ms: r.ms };
    },

    async obtenerRiesgoPorDia() {
      const r = await consultar("riesgoPorDia", "/api/riesgo-por-dia", () => leerJsonl("por_dia"), true);
      return { lista: extraerLista(r.datos), ms: r.ms };
    },

    async obtenerAgregadosExtra() {
      const [hora, mes, clima, anio] = await Promise.all([
        leerJsonl("por_hora").catch(() => []),
        leerJsonl("por_mes").catch(() => []),
        leerJsonl("por_clima").catch(() => []),
        leerJsonl("por_anio").then(a => a[0] || null).catch(() => null)
      ]);
      return { hora, mes, clima, anio };
    },

    async obtenerPredicciones(filtros = {}) {
      const params = new URLSearchParams();
      if (filtros.aerolinea) params.set("aerolinea", filtros.aerolinea);
      if (filtros.origen) params.set("origen", filtros.origen);
      if (filtros.destino) params.set("destino", filtros.destino);
      if (filtros.fecha) params.set("fecha", filtros.fecha);
      if (filtros.riesgo) params.set("riesgo", filtros.riesgo);
      params.set("limite", filtros.limite || 25);

      const query = params.toString();
      const r = await consultar("predicciones", `/api/predicciones?${query}`, () => {
        return DATOS_MOCK.predicciones.filter(p => {
          if (filtros.aerolinea && p.airline_code !== filtros.aerolinea.toUpperCase()) return false;
          if (filtros.origen && p.origin_code !== filtros.origen.toUpperCase()) return false;
          if (filtros.destino && p.dest_code !== filtros.destino.toUpperCase()) return false;
          if (filtros.fecha && p.flight_date !== filtros.fecha) return false;
          if (filtros.riesgo && p.nivel_riesgo !== filtros.riesgo) return false;
          return true;
        });
      });
      return { lista: extraerLista(r.datos), ms: r.ms };
    },

    async obtenerTiempoReal(limite = 50) {
      const r = await consultar("tiempoReal", `/api/tiempo-real?limite=${limite}`, () => {
        const base = [...DATOS_MOCK.tiempo_real];
        const muestra = DATOS_MOCK.predicciones[Math.floor(Math.random() * DATOS_MOCK.predicciones.length)];
        base.unshift({
          recibido_en: new Date().toISOString(),
          latencia_ms: 12 + Math.floor(Math.random() * 15),
          airline_code: muestra.airline_code,
          flight_number: muestra.flight_number,
          origin_code: muestra.origin_code,
          dest_code: muestra.dest_code,
          crs_dep_time: muestra.crs_dep_time,
          prob_retraso: muestra.prob_retraso,
          pred_retraso: muestra.pred_retraso,
          nivel_riesgo: muestra.nivel_riesgo
        });
        return base.slice(0, limite);
      });
      return { lista: extraerLista(r.datos), ms: r.ms };
    },

    async predecirVuelo(payload) {
      const inicio = performance.now();
      if (CONFIG.MODO === "backend") {
        const res = await fetch(`${CONFIG.API_PREDICCION_URL}/predecir`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error(`Error HTTP ${res.status} en /predecir`);
        const json = await res.json();
        const ms = Math.round(performance.now() - inicio);
        tiempos.predecir = { ruta: "POST /predecir", ms, origen: "api" };
        return { resultado: json, ms };
      }

      const hora = Math.floor((payload.crs_dep_time || 1200) / 100);
      const lluvia = payload.clima?.prcp_mm || 0;
      const nieve = payload.clima?.snow_mm || 0;
      let prob = 0.22 + (hora >= 16 ? 0.22 : hora >= 12 ? 0.1 : 0) + (lluvia > 5 ? 0.18 : 0) + (nieve > 0 ? 0.25 : 0);
      prob = Math.min(0.95, Math.max(0.05, Number(prob.toFixed(2))));
      const pred_retraso = prob >= 0.49 ? 1 : 0;
      const nivel_riesgo = prob <= 0.33 ? "bajo" : prob <= 0.66 ? "medio" : "alto";
      const ms = Math.max(1, Math.round(performance.now() - inicio));
      tiempos.predecir = { ruta: "POST /predecir (simulado)", ms, origen: "local" };
      return { resultado: { prob_retraso, pred_retraso, nivel_riesgo }, ms };
    }
  };
})();