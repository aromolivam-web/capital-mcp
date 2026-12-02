// Indicadores técnicos calculados sobre velas { open, high, low, close }.
// Mismos parámetros que usa Ariel en Capital.com.

export function ema(values, period) {
  const out = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function macd(closes, fast = 12, slow = 26, signal = 9) {
  const ef = ema(closes, fast);
  const es = ema(closes, slow);
  const line = closes.map((_, i) => (ef[i] != null && es[i] != null ? ef[i] - es[i] : null));
  const start = line.findIndex((v) => v != null);
  const sig = new Array(closes.length).fill(null);
  if (start >= 0) {
    const s = ema(line.slice(start), signal);
    s.forEach((v, i) => (sig[start + i] = v));
  }
  const hist = line.map((v, i) => (v != null && sig[i] != null ? v - sig[i] : null));
  return { line, signal: sig, hist };
}

// RSI de Wilder
export function rsi(closes, period = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d; else loss -= d;
  }
  gain /= period; loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

// Estocástico (%K suavizado, %D)
export function stochastic(candles, kPeriod = 14, kSmooth = 1, dPeriod = 3) {
  const raw = candles.map((c, i) => {
    if (i < kPeriod - 1) return null;
    const slice = candles.slice(i - kPeriod + 1, i + 1);
    const hh = Math.max(...slice.map((x) => x.high));
    const ll = Math.min(...slice.map((x) => x.low));
    return hh === ll ? 50 : ((c.close - ll) / (hh - ll)) * 100;
  });
  const sma = (arr, p) =>
    arr.map((_, i) => {
      if (i < p - 1) return null;
      const w = arr.slice(i - p + 1, i + 1);
      return w.some((v) => v == null) ? null : w.reduce((a, b) => a + b, 0) / p;
    });
  const k = kSmooth > 1 ? sma(raw, kSmooth) : raw;
  const d = sma(k, dPeriod);
  return { k, d };
}

// ADX de Wilder
export function adx(candles, period = 14) {
  const n = candles.length;
  const out = new Array(n).fill(null);
  if (n < period * 2 + 1) return out;
  const tr = [], pdm = [], ndm = [];
  for (let i = 1; i < n; i++) {
    const c = candles[i], p = candles[i - 1];
    const up = c.high - p.high, down = p.low - c.low;
    pdm.push(up > down && up > 0 ? up : 0);
    ndm.push(down > up && down > 0 ? down : 0);
    tr.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
  }
  let atr = tr.slice(0, period).reduce((a, b) => a + b, 0);
  let sp = pdm.slice(0, period).reduce((a, b) => a + b, 0);
  let sn = ndm.slice(0, period).reduce((a, b) => a + b, 0);
  const dx = [];
  for (let i = period; i <= tr.length; i++) {
    if (i > period) {
      atr = atr - atr / period + tr[i - 1];
      sp = sp - sp / period + pdm[i - 1];
      sn = sn - sn / period + ndm[i - 1];
    }
    const pdi = atr ? (100 * sp) / atr : 0;
    const ndi = atr ? (100 * sn) / atr : 0;
    dx.push(pdi + ndi === 0 ? 0 : (100 * Math.abs(pdi - ndi)) / (pdi + ndi));
  }
  let a = dx.slice(0, period).reduce((x, y) => x + y, 0) / period;
  out[period * 2] = a;
  for (let j = period; j < dx.length; j++) {
    a = (a * (period - 1) + dx[j]) / period;
    out[period + j + 1] = a;
  }
  return out;
}

export function atr(candles, period = 14) {
  if (candles.length < period + 1) return null;
  const tr = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i], p = candles[i - 1];
    tr.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
  }
  let a = tr.slice(0, period).reduce((x, y) => x + y, 0) / period;
  for (let i = period; i < tr.length; i++) a = (a * (period - 1) + tr[i]) / period;
  return a;
}

// Máximos y mínimos de swing (fractales: n velas a cada lado)
export function swings(candles, n = 3) {
  const highs = [], lows = [];
  for (let i = n; i < candles.length - n; i++) {
    const w = candles.slice(i - n, i + n + 1);
    if (candles[i].high === Math.max(...w.map((c) => c.high)))
      highs.push({ index: i, time: candles[i].time, price: candles[i].high });
    if (candles[i].low === Math.min(...w.map((c) => c.low)))
      lows.push({ index: i, time: candles[i].time, price: candles[i].low });
  }
  return { highs, lows };
}

// Fibonacci sobre el último gran movimiento (máximo y mínimo de las velas dadas)
export function fibonacci(candles) {
  let hi = -Infinity, lo = Infinity, hiI = 0, loI = 0;
  candles.forEach((c, i) => {
    if (c.high > hi) { hi = c.high; hiI = i; }
    if (c.low < lo) { lo = c.low; loI = i; }
  });
  const down = hiI < loI; // el máximo fue antes: movimiento bajista
  const range = hi - lo;
  const ratios = [0.236, 0.382, 0.5, 0.618, 0.786];
  const retracements = Object.fromEntries(
    ratios.map((r) => [`${(r * 100).toFixed(1)}%`, round(down ? lo + range * r : hi - range * r)])
  );
  const extensions = Object.fromEntries(
    [1.272, 1.618].map((r) => [`${(r * 100).toFixed(1)}%`, round(down ? hi - range * r : lo + range * r)])
  );
  return {
    movimiento: down ? "bajista (de máximo a mínimo)" : "alcista (de mínimo a máximo)",
    desde: round(down ? hi : lo),
    hasta: round(down ? lo : hi),
    retrocesos: retracements,
    extensiones: extensions,
  };
}

export function round(v, d = 2) {
  return v == null || Number.isNaN(v) ? null : Math.round(v * 10 ** d) / 10 ** d;
}

export function last(arr) {
  for (let i = arr.length - 1; i >= 0; i--) if (arr[i] != null) return arr[i];
  return null;
}
