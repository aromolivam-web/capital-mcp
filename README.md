# Conector de Capital.com para Claude (solo lectura)

Este conector deja que Claude lea datos reales de tu cuenta de Capital.com: precios, velas, análisis técnico, backtesting, posiciones e historial.
**No puede abrir, modificar ni cerrar operaciones.** El código no incluye ninguna función para operar.

## Herramientas que tendrá Claude

| Herramienta | Qué hace |
|---|---|
| `buscar_mercados` | Busca cualquier activo por nombre (oro, nasdaq, apple, bitcoin, EUR/USD…) y devuelve su *epic* |
| `precio_mercado` | Precio actual, spread, máximo y mínimo del día |
| `velas` | Velas OHLC de cualquier temporalidad (1 min a 1 semana) |
| `analisis_tecnico` | Análisis en 1 h, 15 min y 5 min: EMA 9/50, MACD, RSI 3 y 14, ADX 5 y 14, estocástico 14-1-3, ATR, swings, patrones de velas, Fibonacci y soportes/resistencias |
| `backtest` | Prueba un setup con datos reales (hasta 90 días): % de ganadoras, ventaja en R, peor racha y resultados por hora de Panamá |
| `posiciones_abiertas` | Tus posiciones con entrada, stop, take profit y PyG |
| `cuenta` | Saldo y fondos disponibles |
| `historial_operaciones` | Tu actividad de las últimas 24 h |

Todas funcionan con **cualquier activo**: le dices a Claude "analiza el Nasdaq" o "haz un backtest de Apple" y él busca el activo y lo analiza.

---

## Paso 1 — Crear la clave de API en Capital.com

1. Entra a Capital.com → **Configuración** → **Integraciones API** (API integrations).
2. Si te lo pide, activa la verificación en dos pasos (2FA). Es obligatoria para usar la API.
3. Pulsa **Generar nueva clave**, ponle un nombre (por ejemplo "Claude") y define una **contraseña propia para la clave**.
4. Copia la clave y guárdala en un lugar seguro. **No la pegues en ningún chat.**

Para empezar, usa la **cuenta demo** (`CAPITAL_ENV=demo`). Cuando todo funcione, cámbialo a `live`.

## Paso 2 — Subir el código a GitHub

1. Entra a github.com → **New repository** → nombre: `capital-mcp` → márcalo como **Private** → **Create repository**.
2. En el repositorio vacío, pulsa **uploading an existing file**.
3. Descomprime el ZIP y arrastra **todo el contenido** de la carpeta (la carpeta `src`, `package.json`, `render.yaml`, `README.md`, `.gitignore`, `.env.example`).
4. Pulsa **Commit changes**.

## Paso 3 — Publicarlo en Render

1. Entra a **dashboard.render.com** → **New** → **Blueprint**.
2. Conecta tu GitHub si te lo pide y elige el repositorio `capital-mcp`.
3. Render lee el archivo `render.yaml` y te pide tres valores:
   - `CAPITAL_API_KEY` → la clave del paso 1
   - `CAPITAL_IDENTIFIER` → el correo con el que entras a Capital.com
   - `CAPITAL_PASSWORD` → la contraseña que definiste **para la clave** en el paso 1
4. Pulsa **Apply**. Render instala todo y lo enciende (tarda de 2 a 4 minutos).
5. `MCP_SECRET` se genera solo. Para verlo, ve al servicio → **Environment** → copia el valor de `MCP_SECRET`.
6. Copia la dirección de tu servicio. Aparece arriba, algo como `https://capital-mcp-ariel.onrender.com`.

**Comprobación:** abre esa dirección en el navegador. Debe decir *"Conector Capital.com (solo lectura) funcionando."*

## Paso 4 — Agregarlo a Claude

1. En Claude → **Configuración** → **Conectores** → **Agregar conector personalizado**.
2. Nombre: `Capital.com`.
3. URL: tu dirección de Render + `/mcp/` + tu MCP_SECRET:
   `https://capital-mcp-ariel.onrender.com/mcp/EL_VALOR_DE_MCP_SECRET`
4. Guarda y actívalo en la conversación.

Prueba pidiéndole a Claude: *"Analiza el oro con el conector de Capital.com"*.

---

## Seguridad

- Las claves solo viven en Render. No están en el código ni en GitHub.
- El `MCP_SECRET` en la URL funciona como contraseña: **no compartas la URL del conector**.
- El conector solo hace consultas (GET). No puede abrir, cerrar ni modificar operaciones.
- Si crees que la URL o la clave se filtraron: genera una clave nueva en Capital.com, cámbiala en Render y cambia el `MCP_SECRET`.

## Notas

- **Plan gratis de Render:** el servidor se duerme tras 15 minutos sin uso. La primera consulta después de eso tarda entre 30 y 60 segundos en responder; las siguientes son rápidas.
- **Backtest:** es una simulación conservadora. Incluye el spread y, si el stop y el objetivo se tocan en la misma vela, cuenta pérdida. Que un setup funcionara en el pasado no garantiza que funcione en el futuro, y con menos de 30 operaciones el resultado es poco fiable.
- **Límites de Capital.com:** máximo 10 peticiones por segundo; la sesión se renueva sola.
