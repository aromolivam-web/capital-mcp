import { ema, macd, rsi, stochastic, adx, atr, swings, fibonacci, round, last } from "./indicators.js";
import { detectPatterns } from "./patterns.js";

// Hora de Panamá (UTC-5, sin horario de verano)
export function panamaTime(utc) {
  if (!utc) return null;
  const d = new Date(utc.endsWith("Z") ? utc : utc + "Z");
  if (Number.isNaN(d.getTime())) return utc;
  const p = new Date(d.getTime() - 5 * 3600 * 1000);
  const pad = (x) => String(x).padStart(2, "0");
  return `${pad(p.getUTCDate())}/${pad(p.getUTCMonth() + 1)} ${pad(p.getUTCHours())}:${pad(p.getUTCMinutes())}`;
}

function trendLabel(price, e9, e50) {
  if (e9 == null || e50 == null) return "sin datos suficientes";
  if (price < e9 && e9 < e50) return "bajista";
  if (price > e9 && e9 > e50) return "alcista";
  if (e9 < e50) return "bajista débil (precio rebotando)";
  if (e9 > e50) return "alcista débil (precio corrigiendo)";
  return "lateral";
}

export function analyzeTimeframe(candles) {
  if (!candles.length) return { error: "Sin velas" };
  const closes = candles.map((c) => c.close);
  const price = closes[closes.length - 1];
  const e9 = last(ema(closes, 9));
  const e50 = last(ema(closes, 50));
  const m = macd(closes);
  const histNow = last(m.hist);
  const histPrev = m.hist.filter((v) => v != null).slice(-2)[0];
  const st = stochastic(candles, 14, 3, 3); // igual que el gráfico de Ariel
  const closed = candles.slice(0, -1); // la última vela puede estar en curso
  const sw = swings(closed, 3);
  const cur = candles[candles.length - 1];

  return {
    tendencia: trendLabel(price, e9, e50),
    precio: round(price),
    ema9: round(e9),
    ema50: round(e50),
    macd: {
      linea: round(last(m.line), 3),
      senal: round(last(m.signal), 3),
      histograma: round(histNow, 3),
      fuerza:
        histNow == null || histPrev == null
          ? null
          : Math.abs(histNow) > Math.abs(histPrev)
          ? "aumentando"
          : "disminuyendo",
    },
    rsi14: round(last(rsi(closes, 14))),
    adx14: round(last(adx(candles, 14))),
    estocastico: { k: round(last(st.k)), d: round(last(st.d)) },
    atr14: round(atr(candles, 14)),
    ultimos_maximos: sw.highs.slice(-3).map((s) => ({ hora_panama: panamaTime(s.time), precio: round(s.price) })),
    ultimos_minimos: sw.lows.slice(-3).map((s) => ({ hora_panama: panamaTime(s.time), precio: round(s.price) })),
    patrones_ultima_vela_cerrada: detectPatterns(closed),
    vela_en_curso: {
      hora_panama: panamaTime(cur.time),
      apertura: round(cur.open),
      maximo: round(cur.high),
      minimo: round(cur.low),
      actual: round(cur.close),
      color: cur.close > cur.open ? "verde" : cur.close < cur.open ? "roja" : "neutra",
    },
  };
}

export function nearestLevels(price, frames) {
  const all = [];
  for (const f of frames) {
    for (const s of f.ultimos_maximos || []) all.push(s.precio);
    for (const s of f.ultimos_minimos || []) all.push(s.precio);
    if (f.ema9) all.push(f.ema9);
    if (f.ema50) all.push(f.ema50);
  }
  const above = all.filter((v) => v > price).sort((a, b) => a - b);
  const below = all.filter((v) => v < price).sort((a, b) => b - a);
  return {
    resistencias_cercanas: [...new Set(above)].slice(0, 4),
    soportes_cercanos: [...new Set(below)].slice(0, 4),
  };
}

export function summarize(h1, m15, m5) {
  const dir = (t) => (t.startsWith("bajista") ? -1 : t.startsWith("alcista") ? 1 : 0);
  const score = dir(h1.tendencia) + dir(m15.tendencia) + dir(m5.tendencia);
  const notas = [];
  if (Math.abs(score) === 3) notas.push("Las tres temporalidades están alineadas.");
  else notas.push("Las temporalidades no están alineadas: más cautela.");
  if (h1.estocastico.k != null && h1.estocastico.k < 20) notas.push("1 h en sobreventa: vender en soporte es entrar tarde; esperar rebote.");
  if (h1.estocastico.k != null && h1.estocastico.k > 80) notas.push("1 h en sobrecompra: comprar en resistencia es entrar tarde; esperar retroceso.");
  if (m5.adx14 != null && m5.adx14 < 20) notas.push("ADX 14 de 5 min por debajo de 20: mercado lateral a corto plazo.");
  if (m15.adx14 != null && m15.adx14 > 25) notas.push("ADX 14 de 15 min por encima de 25: hay tendencia definida.");
  return {
    sesgo: score <= -2 ? "bajista" : score >= 2 ? "alcista" : "mixto / lateral",
    puntuacion: score,
    notas,
  };
}
