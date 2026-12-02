// Cliente de la API de Capital.com — SOLO LECTURA.
// Este archivo nunca llama a endpoints que abran, modifiquen o cierren operaciones.

const BASES = {
  demo: "https://demo-api-capital.backend-capital.com",
  live: "https://api-capital.backend-capital.com",
};

export class CapitalClient {
  constructor({ apiKey, identifier, password, env = "demo" }) {
    if (!apiKey || !identifier || !password) {
      throw new Error(
        "Faltan variables de entorno: CAPITAL_API_KEY, CAPITAL_IDENTIFIER y CAPITAL_PASSWORD."
      );
    }
    this.apiKey = apiKey;
    this.identifier = identifier;
    this.password = password;
    this.env = env === "live" ? "live" : "demo";
    this.base = process.env.CAPITAL_BASE_URL || BASES[this.env]; // CAPITAL_BASE_URL solo para pruebas
    this.cst = null;
    this.token = null;
    this.lastUse = 0;
    this.loginPromise = null;
  }

  async login() {
    // Evita varios inicios de sesión a la vez
    if (this.loginPromise) return this.loginPromise;
    this.loginPromise = (async () => {
      const res = await fetch(`${this.base}/api/v1/session`, {
        method: "POST",
        headers: { "X-CAP-API-KEY": this.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: this.identifier,
          password: this.password,
          encryptedPassword: false,
        }),
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`No se pudo iniciar sesión en Capital.com (${res.status}): ${txt}`);
      }
      this.cst = res.headers.get("CST");
      this.token = res.headers.get("X-SECURITY-TOKEN");
      this.lastUse = Date.now();
    })();
    try {
      await this.loginPromise;
    } finally {
      this.loginPromise = null;
    }
  }

  // Solo GET: es imposible operar desde aquí.
  async get(path, params = {}) {
    // La sesión de Capital.com caduca tras 10 min sin uso; renovamos a los 9.
    if (!this.cst || Date.now() - this.lastUse > 9 * 60 * 1000) await this.login();
    const url = new URL(this.base + path);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    }
    const doFetch = () =>
      fetch(url, {
        method: "GET",
        headers: { CST: this.cst, "X-SECURITY-TOKEN": this.token },
      });
    let res = await doFetch();
    if (res.status === 401) {
      await this.login();
      res = await doFetch();
    }
    if (!res.ok) {
      const txt = await res.text();
      throw new Error(`Capital.com respondió ${res.status} en ${path}: ${txt}`);
    }
    this.lastUse = Date.now();
    return res.json();
  }

  searchMarkets(term) {
    return this.get("/api/v1/markets", { searchTerm: term });
  }

  market(epic) {
    return this.get(`/api/v1/markets/${encodeURIComponent(epic)}`);
  }

  // resolution: MINUTE, MINUTE_5, MINUTE_15, MINUTE_30, HOUR, HOUR_4, DAY, WEEK
  prices(epic, resolution = "MINUTE_5", max = 200) {
    return this.get(`/api/v1/prices/${encodeURIComponent(epic)}`, {
      resolution,
      max: Math.min(Math.max(max, 10), 1000),
    });
  }

  // Historial largo: pide varias ventanas de hasta 1000 velas usando from/to
  async pricesHistory(epic, resolution, days) {
    const minutes = { MINUTE: 1, MINUTE_5: 5, MINUTE_15: 15, MINUTE_30: 30, HOUR: 60, HOUR_4: 240, DAY: 1440 }[resolution];
    if (!minutes) throw new Error(`Resolución no soportada: ${resolution}`);
    const chunkMs = 900 * minutes * 60 * 1000;
    const end = Date.now();
    let from = end - days * 24 * 3600 * 1000;
    const fmt = (t) => new Date(t).toISOString().slice(0, 19);
    const all = [];
    while (from < end) {
      const to = Math.min(from + chunkMs, end);
      try {
        const r = await this.get(`/api/v1/prices/${encodeURIComponent(epic)}`, {
          resolution, max: 1000, from: fmt(from), to: fmt(to),
        });
        all.push(...(r.prices || []));
      } catch (e) {
        // Ventanas sin datos (fines de semana) devuelven error: se ignoran
        if (!/404|error\.prices\.not-found/i.test(e.message)) throw e;
      }
      from = to;
      await new Promise((ok) => setTimeout(ok, 110)); // respetar límite de peticiones (máx. 10/s)
    }
    const seen = new Set();
    return {
      prices: all
        .filter((p) => { const k = p.snapshotTimeUTC || p.snapshotTime; if (seen.has(k)) return false; seen.add(k); return true; })
        .sort((a, b) => String(a.snapshotTimeUTC || a.snapshotTime).localeCompare(String(b.snapshotTimeUTC || b.snapshotTime))),
    };
  }

  positions() {
    return this.get("/api/v1/positions");
  }

  accounts() {
    return this.get("/api/v1/accounts");
  }

  activityHistory({ from, to, lastPeriod } = {}) {
    return this.get("/api/v1/history/activity", { from, to, lastPeriod, detailed: true });
  }
}

// Convierte la respuesta de /prices en velas simples (precio medio entre bid y ask)
export function toCandles(pricesResponse) {
  const mid = (p) =>
    p && p.bid != null && p.ask != null ? (p.bid + p.ask) / 2 : p?.bid ?? p?.ask ?? null;
  return (pricesResponse?.prices || [])
    .map((p) => ({
      time: p.snapshotTimeUTC || p.snapshotTime,
      open: mid(p.openPrice),
      high: mid(p.highPrice),
      low: mid(p.lowPrice),
      close: mid(p.closePrice),
      volume: p.lastTradedVolume ?? null,
    }))
    .filter((c) => c.open != null && c.close != null);
}
