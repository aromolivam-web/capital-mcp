// Backtesting de setups de corto plazo sobre velas históricas.
// Simulación sencilla y conservadora: si en una misma vela se tocan el stop y el
// objetivo, se cuenta como pérdida (no sabemos cuál llegó primero).

import { ema, atr as atrFn, round } from "./indicators.js";
import { panamaTime } from "./analysis.js";

const body = (c) => Math.abs(c.close - c.open);
const panamaHour = (utc) => {
  const d = new Date(utc.endsWith("Z") ? utc : utc + "Z");
  return (d.getUTCHours() + 24 - 5) % 24;
};

// Devuelve señales { index, direction: 1 compra | -1 venta, stop }
function signals(candles, estrategia, opts) {
  const closes = candles.map((c) => c.close);
  const e9 = ema(closes, 9);
  const e50 = ema(closes, 50);
  const out = [];
  for (let i = 51; i < candles.length - 1; i++) {
    const c = candles[i], p = candles[i - 1];
    if (e9[i] == null || e50[i] == null) continue;
    const downTrend = e9[i] < e50[i];
    const upTrend = e9[i] > e50[i];

    if (estrategia === "rechazo_ema") {
      // Tendencia + el precio toca la EMA 9 y la vela cierra rechazándola
      if (downTrend && c.high >= e9[i] && c.close < e9[i] && c.close < c.open)
        out.push({ index: i, direction: -1, stop: c.high });
      if (upTrend && c.low <= e9[i] && c.close > e9[i] && c.close > c.open)
        out.push({ index: i, direction: 1, stop: c.low });
    }

    if (estrategia === "ruptura") {
      // Cierre fuera del rango de las últimas N velas, a favor de la tendencia
      const n = opts.velasRango;
      const w = candles.slice(i - n, i);
      const hh = Math.max(...w.map((x) => x.high));
      const ll = Math.min(...w.map((x) => x.low));
      if (downTrend && c.close < ll) out.push({ index: i, direction: -1, stop: Math.max(c.high, ll + (hh - ll) / 2) });
      if (upTrend && c.close > hh) out.push({ index: i, direction: 1, stop: Math.min(c.low, hh - (hh - ll) / 2) });
    }

    if (estrategia === "envolvente") {
      // Envolvente a favor de la tendencia
      const bearEng = p.close > p.open && c.close < c.open && c.open >= p.close && c.close <= p.open;
      const bullEng = p.close < p.open && c.close > c.open && c.open <= p.close && c.close >= p.open;
      if (downTrend && bearEng) out.push({ index: i, direction: -1, stop: Math.max(c.high, p.high) });
      if (upTrend && bullEng) out.push({ index: i, direction: 1, stop: Math.min(c.low, p.low) });
    }

    if (estrategia === "pin_bar") {
      const r = c.high - c.low || 1e-9;
      const up = c.high - Math.max(c.open, c.close);
      const lo = Math.min(c.open, c.close) - c.low;
      if (downTrend && up >= 2 * body(c) && up / r > 0.6 && c.high >= e9[i]) out.push({ index: i, direction: -1, stop: c.high });
      if (upTrend && lo >= 2 * body(c) && lo / r > 0.6 && c.low <= e9[i]) out.push({ index: i, direction: 1, stop: c.low });
    }
  }
  return out;
}

export function runBacktest(candles, {
  estrategia = "rechazo_ema",
  riesgoBeneficio = 1.2,
  spread = 0.5,
  margenStop = 0.5,
  maxVelas = 12,
  velasRango = 12,
  stopMinimoAtr = 0.3,
} = {}) {
  const sigs = signals(candles, estrategia, { velasRango });
  const atrVal = atrFn(candles, 14) || 0;
  const trades = [];
  let busyUntil = -1;

  for (const s of sigs) {
    if (s.index <= busyUntil) continue; // una operación a la vez
    const entryCandle = candles[s.index + 1];
    if (!entryCandle) break;
    // Entrada a la apertura de la vela siguiente, pagando el spread
    const entry = entryCandle.open + (s.direction === 1 ? spread / 2 : -spread / 2);
    let stop = s.stop + (s.direction === 1 ? -margenStop : margenStop);
    let risk = Math.abs(entry - stop);
    if (risk < atrVal * stopMinimoAtr) {
      risk = atrVal * stopMinimoAtr;
      stop = entry - s.direction * risk;
    }
    if ((s.direction === 1 && stop >= entry) || (s.direction === -1 && stop <= entry)) continue;
    const target = entry + s.direction * risk * riesgoBeneficio;

    let result = null, exitIndex = null, exitPrice = null;
    for (let j = s.index + 1; j < Math.min(candles.length, s.index + 1 + maxVelas); j++) {
      const c = candles[j];
      // Las órdenes se ejecutan con el precio contrario (spread)
      const hiExec = c.high + (s.direction === -1 ? spread / 2 : -spread / 2);
      const loExec = c.low + (s.direction === -1 ? spread / 2 : -spread / 2);
      const hitStop = s.direction === 1 ? loExec <= stop : hiExec >= stop;
      const hitTarget = s.direction === 1 ? hiExec >= target : loExec <= target;
      if (hitStop) { result = -1; exitIndex = j; exitPrice = stop; break; }
      if (hitTarget) { result = riesgoBeneficio; exitIndex = j; exitPrice = target; break; }
    }
    if (result === null) {
      // Cierre por tiempo
      exitIndex = Math.min(candles.length - 1, s.index + maxVelas);
      const c = candles[exitIndex];
      exitPrice = c.close - (s.direction * spread) / 2;
      result = ((exitPrice - entry) * s.direction) / risk;
    }
    busyUntil = exitIndex;
    trades.push({
      hora: candles[s.index + 1].time,
      direccion: s.direction === 1 ? "compra" : "venta",
      entrada: entry,
      stop,
      objetivo: target,
      salida: exitPrice,
      r: result,
      velas: exitIndex - s.index,
    });
  }

  return summarizeTrades(trades, { estrategia, riesgoBeneficio, spread, maxVelas });
}

function stats(list) {
  if (!list.length) return { operaciones: 0 };
  const wins = list.filter((t) => t.r > 0);
  const total = list.reduce((a, t) => a + t.r, 0);
  let peak = 0, eq = 0, dd = 0, streak = 0, worst = 0;
  for (const t of list) {
    eq += t.r; peak = Math.max(peak, eq); dd = Math.min(dd, eq - peak);
    streak = t.r < 0 ? streak + 1 : 0; worst = Math.max(worst, streak);
  }
  return {
    operaciones: list.length,
    ganadoras_pct: round((wins.length / list.length) * 100, 1),
    r_total: round(total, 2),
    r_medio_por_operacion: round(total / list.length, 3),
    peor_racha_perdedora: worst,
    caida_maxima_r: round(dd, 2),
  };
}

function summarizeTrades(trades, cfg) {
  const byHour = {};
  for (const t of trades) {
    const h = panamaHour(t.hora);
    (byHour[h] ||= []).push(t);
  }
  const porHora = Object.keys(byHour)
    .map(Number)
    .sort((a, b) => a - b)
    .map((h) => ({ hora_panama: `${String(h).padStart(2, "0")}:00`, ...stats(byHour[h]) }));

  const bloques = {
    "madrugada 00–06": (h) => h < 6,
    "mañana 06–12 (Londres + Nueva York)": (h) => h >= 6 && h < 12,
    "tarde 12–18": (h) => h >= 12 && h < 18,
    "noche 18–24": (h) => h >= 18,
  };
  const porBloque = Object.fromEntries(
    Object.entries(bloques).map(([k, f]) => [k, stats(trades.filter((t) => f(panamaHour(t.hora))))])
  );

  const s = stats(trades);
  return {
    configuracion: cfg,
    nota:
      "Resultados en R (1 R = lo que se arriesga por operación). R medio > 0 = ventaja estadística. Con menos de 30 operaciones el resultado es poco fiable. Si stop y objetivo caen en la misma vela, se cuenta como pérdida.",
    global: s,
    compras: stats(trades.filter((t) => t.direccion === "compra")),
    ventas: stats(trades.filter((t) => t.direccion === "venta")),
    por_franja_horaria: porBloque,
    por_hora: porHora,
    ultimas_operaciones: trades.slice(-10).map((t) => ({
      ...t,
      hora: panamaTime(t.hora),
      entrada: round(t.entrada), stop: round(t.stop), objetivo: round(t.objetivo), salida: round(t.salida), r: round(t.r, 2),
    })),
  };
}
