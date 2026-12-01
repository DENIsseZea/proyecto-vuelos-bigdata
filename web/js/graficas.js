// graficas.js - colores, formatos y graficas comunes (Apache ECharts)

export const COLOR = {
  marino: "#0B1F3A", cielo: "#2E86DE", ambar: "#F5A623",
  verde: "#1ABC9C", coral: "#E74C3C", gris: "#6B7A90", borde: "#E4E9F0"
};

// ---- formatos
export const num = n => Number(n).toLocaleString("es-MX");
export const pct = n => Number(n).toFixed(1) + " %";
export const hora = hhmm => String(hhmm).padStart(4, "0").replace(/(\d\d)(\d\d)/, "$1:$2");
export const fecha = f => String(f || "").slice(0, 10);
export const riesgo = nivel => `<span class="riesgo ${nivel}">${nivel}</span>`;

// color segun el % de vuelos con retraso (mapa)
export function colorRetraso(p) {
  if (p < 15) return COLOR.verde;
  if (p <= 20) return COLOR.ambar;
  return COLOR.coral;
}

// ---- graficas creadas (para redimensionarlas al cambiar de pestana)
const creadas = [];
export function redimensionar() { creadas.forEach(g => g.resize()); }
window.addEventListener("resize", redimensionar);

function crear(id) {
  const g = echarts.init(document.getElementById(id));
  creadas.push(g);
  return g;
}

const ejeTexto = { color: COLOR.gris, fontSize: 11 };
const lineaSuave = { lineStyle: { color: COLOR.borde } };
const tooltipBase = { backgroundColor: "#fff", borderColor: COLOR.borde, textStyle: { color: COLOR.marino } };

// barras simples; la barra mas alta se resalta en ambar
export function barras(id, etiquetas, valores, { horizontal = false, unidad = "%", resaltarMax = true } = {}) {
  const max = Math.max(...valores);
  const datos = valores.map(v => ({
    value: v,
    itemStyle: { color: resaltarMax && v === max ? COLOR.ambar : COLOR.cielo, borderRadius: horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0] }
  }));
  const categorias = { type: "category", data: etiquetas, axisLabel: ejeTexto, axisLine: lineaSuave, axisTick: { show: false } };
  const valoresEje = { type: "value", axisLabel: { ...ejeTexto, formatter: "{value}" + (unidad === "%" ? " %" : "") }, splitLine: lineaSuave };
  crear(id).setOption({
    grid: { left: horizontal ? 8 : 40, right: 24, top: 16, bottom: 8, containLabel: true },
    tooltip: { ...tooltipBase, trigger: "axis", axisPointer: { type: "shadow" },
               valueFormatter: v => Number(v).toFixed(1) + (unidad === "%" ? " %" : "") },
    xAxis: horizontal ? valoresEje : categorias,
    yAxis: horizontal ? { ...categorias, inverse: true } : valoresEje,
    series: [{ type: "bar", data: datos, barMaxWidth: 34 }]
  });
}

// mapa de calor hora x dia
export function mapaCalor(id, filas, dias) {
  const horas = [...Array(24).keys()];
  const datos = filas.map(f => [f.hora, f.dia - 1, f.pct_retraso, f.vuelos, f.prob_promedio]);
  const valores = datos.map(d => d[2]);
  crear(id).setOption({
    grid: { left: 90, right: 20, top: 10, bottom: 70 },
    tooltip: { ...tooltipBase, formatter: p =>
      `${dias[p.value[1]]} ${p.value[0]}:00<br>${pct(p.value[2])} con retraso<br>${num(p.value[3])} vuelos<br>riesgo del modelo: ${pct(p.value[4] * 100)}` },
    xAxis: { type: "category", data: horas.map(h => h + ":00"), axisLabel: ejeTexto, axisLine: lineaSuave, axisTick: { show: false }, splitArea: { show: false } },
    yAxis: { type: "category", data: dias, inverse: true, axisLabel: ejeTexto, axisLine: lineaSuave, axisTick: { show: false } },
    visualMap: { dimension: 2, min: Math.min(...valores), max: Math.max(...valores), calculable: false, orient: "horizontal", left: "center", bottom: 0,
                 itemWidth: 12, itemHeight: 160, textStyle: ejeTexto, formatter: v => pct(v),
                 inRange: { color: ["#EAF4FD", COLOR.cielo, COLOR.ambar, COLOR.coral] } },
    series: [{ type: "heatmap", data: datos, itemStyle: { borderColor: "#fff", borderWidth: 2, borderRadius: 3 } }]
  });
}

// medidor de probabilidad (consulta)
let medidor = null;
export function medidorProbabilidad(id, prob) {
  if (!medidor) medidor = crear(id);
  medidor.setOption({
    series: [{
      type: "gauge", min: 0, max: 100, startAngle: 200, endAngle: -20, radius: "95%", center: ["50%", "62%"],
      axisLine: { lineStyle: { width: 16, color: [[0.33, COLOR.verde], [0.66, COLOR.ambar], [1, COLOR.coral]] } },
      pointer: { width: 5, itemStyle: { color: COLOR.marino } },
      axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false },
      anchor: { show: true, size: 12, itemStyle: { color: COLOR.marino } },
      title: { show: false },
      detail: { valueAnimation: true, formatter: v => v.toFixed(1) + " %", fontSize: 30, fontWeight: 700, color: COLOR.marino, offsetCenter: [0, "35%"] },
      data: [{ value: prob * 100 }]
    }]
  });
}
