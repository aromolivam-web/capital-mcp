// Conector MCP de Capital.com para Claude — SOLO LECTURA.
// No incluye ninguna herramienta para abrir, modificar o cerrar operaciones.

import express from "express";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CapitalClient, toCandles } from "./capital.js";
import { analyzeTimeframe, nearestLevels, summarize, panamaTime } from "./analysis.js";
import { fibonacci, round } from "./indicators.js";
import { runBacktest } from "./backtest.js";

const PORT = process.env.PORT || 3000;
const SECRET = process.env.MCP_SECRET; // forma parte de la URL: /mcp/<MCP_SECRET>

if (!SECRET || SECRET.length < 16) {
  console.error("Falta MCP_SECRET (mínimo 16 caracteres). Es la contraseña que va en la URL del conector.");
  process.exit(1);
}

let client;
function capital() {
  if (!client) {
    client = new CapitalClient({
      apiKey: process.env.CAPITAL_API_KEY,
      identifier: process.env.CAPITAL_IDENTIFIER,
      password: process.env.CAPITAL_PASSWORD,
      env: process.env.CAPITAL_ENV || "demo",
    });
  }
  return client;
}

const json = (data) => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });
const fail = (e) => ({ content: [{ type: "text", text: `Error: ${e.message}` }], isError: true });

function snapshotInfo(m) {
  const s = m.snapshot || {};
  return {
    epic: m.instrument?.epic,
    nombre: m.instrument?.name,
    estado: s.marketStatus,
    venta: s.bid,
    compra: s.offer,
    spread: s.bid != null && s.offer != null ? round(s.offer - s.bid, 4) : null,
    maximo_dia: s.high,
    minimo_dia: s.low,
    cambio_porcentual: s.percentageChange,
    actualizado_panama: panamaTime(s.updateTimeUTC),
  };
}

function buildServer() {
  const server = new McpServer({ name: "capital-com-lectura", version: "1.0.0" });

  server.registerTool(
    "buscar_mercados",
    {
      title: "Buscar mercados",
      description: "Busca instrumentos en Capital.com por nombre (ej. 'gold', 'nasdaq', 'apple') y devuelve su epic, precio y estado.",
      inputSchema: { texto: z.string().describe("Texto a buscar") },
    },
    async ({ texto }) => {
      try {
        const r = await capital().searchMarkets(texto);
        return json(
          (r.markets || []).slice(0, 15).map((m) => ({
            epic: m.epic,
            nombre: m.instrumentName,
            tipo: m.instrumentType,
            estado: m.marketStatus,
            venta: m.bid,
            compra: m.offer,
            cambio_porcentual: m.percentageChange,
          }))
        );
      } catch (e) { return fail(e); }
    }
  );

  server.registerTool(
    "precio_mercado",
    {
      title: "Precio de un mercado",
      description: "Precio actual, spread, máximo y mínimo del día de un instrumento por su epic (ej. GOLD).",
      inputSchema: { epic: z.string().describe("Epic del instrumento, ej. GOLD") },
    },
    async ({ epic }) => {
      try { return json(snapshotInfo(await capital().market(epic))); } catch (e) { return fail(e); }
    }
  );

  server.registerTool(
    "velas",
    {
      title: "Velas (OHLC)",
      description: "Velas históricas de un instrumento. Resoluciones: MINUTE, MINUTE_5, MINUTE_15, MINUTE_30, HOUR, HOUR_4, DAY, WEEK. Precio medio entre compra y venta. Horas en Panamá.",
      inputSchema: {
        epic: z.string(),
        resolucion: z.enum(["MINUTE", "MINUTE_5", "MINUTE_15", "MINUTE_30", "HOUR", "HOUR_4", "DAY", "WEEK"]).default("MINUTE_5"),
        cantidad: z.number().int().min(10).max(1000).default(100),
      },
    },
    async ({ epic, resolucion, cantidad }) => {
      try {
        const c = toCandles(await capital().prices(epic, resolucion, cantidad));
        return json(c.map((x) => ({ hora_panama: panamaTime(x.time), a: round(x.open), max: round(x.high), min: round(x.low), c: round(x.close), vol: x.volume })));
      } catch (e) { return fail(e); }
    }
  );

  server.registerTool(
    "analisis_tecnico",
    {
      title: "Análisis técnico multitemporal",
      description:
        "Análisis completo de un instrumento en 1 h, 15 min y 5 min: tendencia, EMA 9/50, MACD 12-26-9, RSI 14, ADX 14, estocástico 14-3-3, ATR 14 (misma configuración que el gráfico de Ariel), máximos y mínimos de swing, patrones de velas, Fibonacci, soportes y resistencias cercanas, precio y spread actuales. Úsalo antes de dar cualquier lectura de trading.",
      inputSchema: { epic: z.string().default("GOLD").describe("Epic del instrumento, ej. GOLD") },
    },
    async ({ epic }) => {
      try {
        const api = capital();
        // Secuencial para respetar el límite de peticiones de Capital.com
        const mkt = await api.market(epic);
        const h1c = toCandles(await api.prices(epic, "HOUR", 200));
        const m15c = toCandles(await api.prices(epic, "MINUTE_15", 200));
        const m5c = toCandles(await api.prices(epic, "MINUTE_5", 200));
        const h1 = analyzeTimeframe(h1c);
        const m15 = analyzeTimeframe(m15c);
        const m5 = analyzeTimeframe(m5c);
        const snap = snapshotInfo(mkt);
        const price = snap.venta != null && snap.compra != null ? (snap.venta + snap.compra) / 2 : m5.precio;
        return json({
          mercado: snap,
          resumen: summarize(h1, m15, m5),
          niveles: nearestLevels(price, [h1, m15, m5]),
          fibonacci: {
            ultimas_24h_en_1h: fibonacci(h1c.slice(-24)),
            ultimas_8h_en_15min: fibonacci(m15c.slice(-32)),
          },
          "1h": h1,
          "15min": m15,
          "5min": m5,
        });
      } catch (e) { return fail(e); }
    }
  );

  server.registerTool(
    "backtest",
    {
      title: "Backtesting de un setup",
      description:
        "Prueba un setup sobre datos históricos reales (hasta 1 año en 15 min/1 h; hasta 120 días en 5 min) y devuelve % de ganadoras, R medio (ventaja), peor racha, caída máxima y resultados por hora de Panamá. Estrategias: 'rechazo_ema' (rebote a la EMA 9 rechazado, a favor de la tendencia EMA 9/50), 'ruptura' (cierre fuera del rango de las últimas N velas a favor de la tendencia), 'envolvente' (vela envolvente a favor de la tendencia), 'pin_bar' (mecha larga de rechazo en la EMA 9 a favor de la tendencia). El stop va detrás de la vela de señal; el objetivo = riesgo × riesgo_beneficio.",
      inputSchema: {
        epic: z.string().default("GOLD"),
        resolucion: z.enum(["MINUTE_5", "MINUTE_15", "MINUTE_30", "HOUR"]).default("MINUTE_15"),
        dias: z.number().int().min(1).max(365).default(30).describe("Días de historia. Máximo 120 en MINUTE_5 y 365 en el resto"),
        estrategia: z.enum(["rechazo_ema", "ruptura", "envolvente", "pin_bar"]).default("rechazo_ema"),
        riesgo_beneficio: z.number().min(0.5).max(5).default(1.2),
        max_velas: z.number().int().min(2).max(100).default(12).describe("Velas máximas que dura la operación antes de cerrarla"),
        velas_rango: z.number().int().min(4).max(100).default(12).describe("Solo para 'ruptura'"),
      },
    },
    async ({ epic, resolucion, dias, estrategia, riesgo_beneficio, max_velas, velas_rango }) => {
      try {
        const api = capital();
        const maxDias = resolucion === "MINUTE_5" ? 120 : 365;
        if (dias > maxDias) {
          return json({ error: `Con ${resolucion} el máximo es ${maxDias} días (para que la consulta no tarde demasiado). Usa MINUTE_15 o HOUR para 1 año.` });
        }
        const snap = snapshotInfo(await api.market(epic));
        const candles = toCandles(await api.pricesHistory(epic, resolucion, dias));
        if (candles.length < 100) return json({ error: "Muy pocas velas para un backtest fiable", velas: candles.length });
        const r = runBacktest(candles, {
          estrategia,
          riesgoBeneficio: riesgo_beneficio,
          spread: snap.spread ?? 0,
          margenStop: (snap.spread ?? 0),
          maxVelas: max_velas,
          velasRango: velas_rango,
        });
        return json({
          instrumento: snap.nombre,
          velas_analizadas: candles.length,
          desde_panama: panamaTime(candles[0].time),
          hasta_panama: panamaTime(candles[candles.length - 1].time),
          ...r,
        });
      } catch (e) { return fail(e); }
    }
  );

  server.registerTool(
    "posiciones_abiertas",
    {
      title: "Posiciones abiertas",
      description: "Lista las posiciones abiertas con dirección, tamaño, entrada, stop, take profit y ganancia o pérdida actual. Solo lectura.",
      inputSchema: {},
    },
    async () => {
      try {
        const r = await capital().positions();
        return json(
          (r.positions || []).map(({ position: p, market: m }) => ({
            instrumento: m?.instrumentName,
            epic: m?.epic,
            direccion: p.direction === "SELL" ? "venta" : "compra",
            cantidad: p.size,
            entrada: p.level,
            stop: p.stopLevel ?? null,
            take_profit: p.profitLevel ?? null,
            pyg: p.upl,
            moneda: p.currency,
            apalancamiento: p.leverage,
            abierta_panama: panamaTime(p.createdDateUTC),
            precio_venta: m?.bid,
            precio_compra: m?.offer,
          }))
        );
      } catch (e) { return fail(e); }
    }
  );

  server.registerTool(
    "cuenta",
    {
      title: "Estado de la cuenta",
      description: "Saldo, fondos disponibles y ganancia o pérdida de las cuentas. Solo lectura.",
      inputSchema: {},
    },
    async () => {
      try {
        const r = await capital().accounts();
        return json(
          (r.accounts || []).map((a) => ({
            nombre: a.accountName,
            preferida: a.preferred,
            moneda: a.currency,
            saldo: a.balance?.balance,
            disponible: a.balance?.available,
            pyg: a.balance?.profitLoss,
            patrimonio: a.balance?.deposit,
          }))
        );
      } catch (e) { return fail(e); }
    }
  );

  server.registerTool(
    "historial_operaciones",
    {
      title: "Historial de operaciones",
      description: "Actividad reciente de la cuenta (aperturas, cierres, cambios de stop). 'segundos' = cuánto tiempo hacia atrás, máximo 86400 (24 h).",
      inputSchema: { segundos: z.number().int().min(60).max(86400).default(86400) },
    },
    async ({ segundos }) => {
      try {
        const r = await capital().activityHistory({ lastPeriod: segundos });
        return json(
          (r.activities || []).map((a) => ({
            hora_panama: panamaTime(a.dateUTC),
            epic: a.epic,
            tipo: a.type,
            estado: a.status,
            origen: a.source,
            detalles: a.details,
          }))
        );
      } catch (e) { return fail(e); }
    }
  );

  return server;
}

const app = express();
app.use(express.json({ limit: "1mb" }));

app.get("/", (_req, res) => res.send("Conector Capital.com (solo lectura) funcionando."));

// La contraseña va en la URL: /mcp/<MCP_SECRET>. Se compara de forma segura
// (sirve aunque tenga símbolos como + / =).
function validSecret(req) {
  // El secreto puede contener "/" (Render lo genera en base64), así que se toma
  // todo lo que va después de /mcp/
  const raw = Array.isArray(req.params.secret) ? req.params.secret.join("/") : req.params.secret || "";
  let decoded;
  try { decoded = decodeURIComponent(raw); } catch { decoded = raw; }
  const given = Buffer.from(decoded);
  const expected = Buffer.from(SECRET);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

app.post("/mcp/*secret", async (req, res) => {
  if (!validSecret(req)) {
    console.warn(`Petición rechazada: secreto incorrecto (${new Date().toISOString()})`);
    return res.status(404).send("No encontrado");
  }
  console.log(`Petición MCP: ${req.body?.method || "?"} ${req.body?.params?.name || ""}`);
  try {
    const server = buildServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Error interno" }, id: null });
    }
  }
});

app.get("/mcp/*secret", (_req, res) => res.status(405).set("Allow", "POST").send("Método no permitido"));
app.delete("/mcp/*secret", (_req, res) => res.status(405).set("Allow", "POST").send("Método no permitido"));

app.listen(PORT, () => {
  console.log(`Conector escuchando en el puerto ${PORT} (entorno Capital.com: ${process.env.CAPITAL_ENV || "demo"})`);
});
