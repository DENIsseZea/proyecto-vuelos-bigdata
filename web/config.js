// Configuración del dashboard
// Cambia MODO a "backend" cuando el servidor Express (puerto 3000) esté corriendo.
const CONFIG = {
  MODO: "backend", // "local" | "backend"
  BACKEND_URL: "http://localhost:3000",
  API_PREDICCION_URL: "http://localhost:8000",
  INTERVALO_TIEMPO_REAL_MS: 5000
};

// Datos locales de respaldo (misma estructura que devuelve MongoDB / Express)
const DATOS_MOCK = {
  // valores reales del modelo entrenado en EMR (compartir/modelo/metricas.json)
  modelo: {
    nombre: "lightgbm",
    umbral: 0.49,
    arboles: 256,
    filas: { train: 5912085, valid: 685495, test: 1319684 },
    segundos_entrenamiento: 222,
    linea_base_exactitud: 0.8217,
    metricas: { exactitud: 0.6879, precision: 0.2844, recall: 0.495, f1: 0.3612, auc: 0.6645 },
    matriz_confusion: { tn: 791294, fp: 293075, fn: 118845, tp: 116470 },
    importancia: [
      { variable: "origin_code", porcentaje: 20.36 },
      { variable: "dest_code", porcentaje: 18.08 },
      { variable: "dep_hour", porcentaje: 17.41 },
      { variable: "prcp_mm", porcentaje: 11.49 },
      { variable: "airline_code", porcentaje: 6.92 },
      { variable: "day_of_month", porcentaje: 6.76 },
      { variable: "tmax_c", porcentaje: 4.48 },
      { variable: "tmin_c", porcentaje: 3.63 },
      { variable: "day_of_week", porcentaje: 3.03 },
      { variable: "awnd_kmh", porcentaje: 2.39 },
      { variable: "snow_mm", porcentaje: 1.85 },
      { variable: "origin_lon", porcentaje: 0.62 },
      { variable: "dest_lon", porcentaje: 0.6 },
      { variable: "crs_elapsed_min", porcentaje: 0.59 },
      { variable: "distance_km", porcentaje: 0.51 },
      { variable: "snwd_mm", porcentaje: 0.46 },
      { variable: "origin_lat", porcentaje: 0.38 },
      { variable: "dest_lat", porcentaje: 0.22 },
      { variable: "is_weekend", porcentaje: 0.2 }
    ]
  },
  predicciones: [
    { flight_date: "2019-11-15", airline_code: "AA", airline_name: "American Airlines Inc.", flight_number: 1042, origin_code: "ORD", dest_code: "LGA", route: "ORD-LGA", crs_dep_time: 1830, is_delayed_15: 1, prob_retraso: 0.72, pred_retraso: 1, nivel_riesgo: "alto" },
    { flight_date: "2019-11-18", airline_code: "DL", airline_name: "Delta Air Lines Inc.", flight_number: 412, origin_code: "ATL", dest_code: "JFK", route: "ATL-JFK", crs_dep_time: 915, is_delayed_15: 0, prob_retraso: 0.21, pred_retraso: 0, nivel_riesgo: "bajo" },
    { flight_date: "2019-11-22", airline_code: "UA", airline_name: "United Air Lines Inc.", flight_number: 889, origin_code: "EWR", dest_code: "SFO", route: "EWR-SFO", crs_dep_time: 1700, is_delayed_15: 1, prob_retraso: 0.58, pred_retraso: 1, nivel_riesgo: "medio" },
    { flight_date: "2019-12-01", airline_code: "WN", airline_name: "Southwest Airlines Co.", flight_number: 2310, origin_code: "DEN", dest_code: "LAS", route: "DEN-LAS", crs_dep_time: 1420, is_delayed_15: 0, prob_retraso: 0.44, pred_retraso: 0, nivel_riesgo: "medio" },
    { flight_date: "2019-12-05", airline_code: "B6", airline_name: "JetBlue Airways", flight_number: 518, origin_code: "BOS", dest_code: "FLL", route: "BOS-FLL", crs_dep_time: 1945, is_delayed_15: 1, prob_retraso: 0.79, pred_retraso: 1, nivel_riesgo: "alto" },
    { flight_date: "2019-12-10", airline_code: "AS", airline_name: "Alaska Airlines Inc.", flight_number: 304, origin_code: "SEA", dest_code: "LAX", route: "SEA-LAX", crs_dep_time: 730, is_delayed_15: 0, prob_retraso: 0.18, pred_retraso: 0, nivel_riesgo: "bajo" },
    { flight_date: "2019-12-14", airline_code: "OO", airline_name: "SkyWest Airlines Inc.", flight_number: 5412, origin_code: "DFW", dest_code: "MSP", route: "DFW-MSP", crs_dep_time: 1610, is_delayed_15: 1, prob_retraso: 0.67, pred_retraso: 1, nivel_riesgo: "alto" },
    { flight_date: "2019-12-19", airline_code: "NK", airline_name: "Spirit Air Lines", flight_number: 901, origin_code: "MCO", dest_code: "DTW", route: "MCO-DTW", crs_dep_time: 1310, is_delayed_15: 0, prob_retraso: 0.51, pred_retraso: 1, nivel_riesgo: "medio" },
    { flight_date: "2019-12-23", airline_code: "DL", airline_name: "Delta Air Lines Inc.", flight_number: 1890, origin_code: "MSP", dest_code: "PHX", route: "MSP-PHX", crs_dep_time: 1100, is_delayed_15: 0, prob_retraso: 0.29, pred_retraso: 0, nivel_riesgo: "bajo" },
    { flight_date: "2019-12-28", airline_code: "UA", airline_name: "United Air Lines Inc.", flight_number: 1523, origin_code: "ORD", dest_code: "DEN", route: "ORD-DEN", crs_dep_time: 2015, is_delayed_15: 1, prob_retraso: 0.81, pred_retraso: 1, nivel_riesgo: "alto" }
  ],
  tiempo_real: [
    { recibido_en: "2026-11-29T15:04:50Z", latencia_ms: 18, airline_code: "DL", flight_number: 1234, origin_code: "ATL", dest_code: "JFK", crs_dep_time: 1800, prob_retraso: 0.64, pred_retraso: 1, nivel_riesgo: "medio" },
    { recibido_en: "2026-11-29T15:04:45Z", latencia_ms: 14, airline_code: "AA", flight_number: 845, origin_code: "DFW", dest_code: "MIA", crs_dep_time: 1430, prob_retraso: 0.25, pred_retraso: 0, nivel_riesgo: "bajo" },
    { recibido_en: "2026-11-29T15:04:40Z", latencia_ms: 21, airline_code: "UA", flight_number: 390, origin_code: "ORD", dest_code: "EWR", crs_dep_time: 1915, prob_retraso: 0.77, pred_retraso: 1, nivel_riesgo: "alto" }
  ]
};