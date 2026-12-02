// Detección de patrones de velas en las últimas velas CERRADAS.

const body = (c) => Math.abs(c.close - c.open);
const range = (c) => c.high - c.low || 1e-9;
const upperWick = (c) => c.high - Math.max(c.open, c.close);
const lowerWick = (c) => Math.min(c.open, c.close) - c.low;
const isBull = (c) => c.close > c.open;
const isBear = (c) => c.close < c.open;

export function detectPatterns(candles) {
  const found = [];
  const n = candles.length;
  if (n < 3) return found;
  const c = candles[n - 1], p = candles[n - 2], pp = candles[n - 3];
  const avgBody =
    candles.slice(-20).reduce((a, x) => a + body(x), 0) / Math.min(20, n) || 1e-9;

  // Una vela
  if (body(c) / range(c) < 0.1)
    found.push({ patron: "Doji", sesgo: "indecisión", nota: "Solo importa en un nivel clave y con confirmación." });
  if (lowerWick(c) >= 2 * body(c) && upperWick(c) <= body(c) * 0.5 && body(c) / range(c) >= 0.1)
    found.push({ patron: "Martillo / pin bar alcista", sesgo: "alcista", nota: "Rechazo de precios bajos; fuerte en soporte." });
  if (upperWick(c) >= 2 * body(c) && lowerWick(c) <= body(c) * 0.5 && body(c) / range(c) >= 0.1)
    found.push({ patron: "Estrella fugaz / pin bar bajista", sesgo: "bajista", nota: "Rechazo de precios altos; fuerte en resistencia." });
  if (body(c) / range(c) > 0.9 && body(c) > avgBody * 1.3)
    found.push({ patron: isBull(c) ? "Marubozu alcista" : "Marubozu bajista", sesgo: isBull(c) ? "alcista" : "bajista", nota: "Fuerza clara, casi sin mechas." });

  // Dos velas
  if (isBear(p) && isBull(c) && c.close >= p.open && c.open <= p.close)
    found.push({ patron: "Envolvente alcista", sesgo: "alcista", nota: "El cuerpo verde envuelve al rojo anterior." });
  if (isBull(p) && isBear(c) && c.open >= p.close && c.close <= p.open)
    found.push({ patron: "Envolvente bajista", sesgo: "bajista", nota: "El cuerpo rojo envuelve al verde anterior." });
  if (c.high <= p.high && c.low >= p.low)
    found.push({ patron: "Vela interior (inside bar)", sesgo: "compresión", nota: `Operar la ruptura del rango ${p.low.toFixed(2)}–${p.high.toFixed(2)}.` });

  // Tres velas
  const mid = (x) => (x.open + x.close) / 2;
  if (isBear(pp) && body(pp) > avgBody && body(p) < avgBody * 0.5 && isBull(c) && c.close > mid(pp))
    found.push({ patron: "Estrella de la mañana", sesgo: "alcista", nota: "Giro de 3 velas desde abajo." });
  if (isBull(pp) && body(pp) > avgBody && body(p) < avgBody * 0.5 && isBear(c) && c.close < mid(pp))
    found.push({ patron: "Estrella de la tarde", sesgo: "bajista", nota: "Giro de 3 velas desde arriba." });
  if ([pp, p, c].every(isBull) && c.close > p.close && p.close > pp.close && [pp, p, c].every((x) => body(x) > avgBody * 0.8))
    found.push({ patron: "Tres soldados blancos", sesgo: "alcista", nota: "Tres velas verdes fuertes seguidas." });
  if ([pp, p, c].every(isBear) && c.close < p.close && p.close < pp.close && [pp, p, c].every((x) => body(x) > avgBody * 0.8))
    found.push({ patron: "Tres cuervos negros", sesgo: "bajista", nota: "Tres velas rojas fuertes seguidas." });

  return found;
}
