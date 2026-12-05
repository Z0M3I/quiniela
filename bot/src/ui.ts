import { config } from "./config";
import type { MarketRow, UserRow } from "./db";
import type { MarketView, PositionView } from "./markets";

export type Keyboard = Array<Array<{ text: string; callback_data: string }>>;

const nf = new Intl.NumberFormat("es", { maximumFractionDigits: 2 });
const nf4 = new Intl.NumberFormat("es", { maximumFractionDigits: 4 });

export function fmt(n: number, decimals = 2): string {
  return (decimals === 4 ? nf4 : nf).format(n);
}

export function pct(p: number): string {
  return `${(p * 100).toFixed(1)}%`;
}

export function bar(p: number): string {
  const blocks = 20;
  const filled = Math.max(0, Math.min(blocks, Math.floor(p * blocks)));
  return "▓".repeat(filled) + "░".repeat(blocks - filled);
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function formatDuration(seconds: number): string {
  if (seconds <= 0) return "0s";
  if (seconds < 60) return `${Math.floor(seconds)}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    return m ? `${h}h ${m}m` : `${h}h`;
  }
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  return h ? `${d}d ${h}h` : `${d}d`;
}

export function formatDate(unixTs: number): string {
  return new Intl.DateTimeFormat("es", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: config.timezone,
  }).format(new Date(unixTs * 1000));
}

export function timeLeft(endTs: number, now = Math.floor(Date.now() / 1000)): string {
  return formatDuration(Math.max(0, endTs - now));
}

export function displayName(username: string | null, firstName: string | null): string {
  return username ? `@${username}` : firstName ?? "alguien";
}

function sourceLink(url: string | null): string {
  if (!url) return "";
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return `\n🔗 <a href="${escapeHtml(url)}">${escapeHtml(host)}</a>`;
  } catch {
    return `\n🔗 ${escapeHtml(url)}`;
  }
}

export function renderCard(view: MarketView, detail = false): { text: string; keyboard: Keyboard } {
  const { row, state, stats, lastTrade } = view;
  const yes = state.resolved ? (state.winner === "yes" ? 1 : 0) : state.price;
  const no = 1 - yes;
  const open = !state.resolved && !state.expired;

  let status: string;
  if (state.resolved) {
    status = `✅ <b>Resuelto: ${state.winner === "yes" ? "SÍ" : "NO"}</b>`;
  } else if (state.expired) {
    status = "⏳ <b>Cerrado, pendiente de resolución</b>";
  } else {
    status = `🕒 Cierra: <b>${formatDate(row.end_ts)}</b> (${config.timezoneLabel}) · en ${timeLeft(
      row.end_ts,
    )}`;
  }

  const last = lastTrade
    ? `\n🕒 Último: ${escapeHtml(displayName(lastTrade.username, lastTrade.first_name))} ${
        lastTrade.direction === "usdcToYes" || lastTrade.direction === "usdcToNo"
          ? `compró ${fmt(lastTrade.amount_out / 1e6)} ${lastTrade.side === "yes" ? "SÍ" : "NO"} por ${fmt(
              lastTrade.amount_in / 1e6,
            )} qUSDC`
          : `vendió ${fmt(lastTrade.amount_in / 1e6)} ${lastTrade.side === "yes" ? "SÍ" : "NO"}`
      }`
    : "";

  const lines = [
    `🟨 <b>Quiniela #${row.id}</b>`,
    `<b>${escapeHtml(row.question)}</b>`,
    "",
    `SÍ  ${bar(yes)} <b>${pct(yes)}</b>`,
    `NO  ${bar(no)} <b>${pct(no)}</b>`,
    "",
    status,
    `💧 ${fmt(row.seed_usdc)} qUSDC de liquidez · ${stats.trades} trades · ${fmt(
      stats.buyVolume / 1e6,
    )} qUSDC de volumen`,
    `📜 ${escapeHtml(row.rule)}${sourceLink(row.source_url)}`,
    last,
  ];

  if (detail) {
    lines.push(
      "",
      `<b>Detalle</b>`,
      `ID on-chain: <code>${row.market_id}</code>`,
      `PDA: <code>${row.market_pda}</code>`,
      `Cierra: ${formatDate(row.end_ts)} (${config.timezoneLabel})`,
      `Comisiones: ${fmt(stats.fees / 1e6, 4)} qUSDC`,
      `Creador: <a href="https://solscan.io/account/${row.market_pda}?cluster=devnet">ver en Solscan</a>`,
    );
  }

  const keyboard: Keyboard = [];
  if (open) {
    keyboard.push([
      { text: "SÍ 1", callback_data: `q:buy:${row.id}:yes:1` },
      { text: "SÍ 5", callback_data: `q:buy:${row.id}:yes:5` },
      { text: "SÍ 10", callback_data: `q:buy:${row.id}:yes:10` },
    ]);
    keyboard.push([
      { text: "NO 1", callback_data: `q:buy:${row.id}:no:1` },
      { text: "NO 5", callback_data: `q:buy:${row.id}:no:5` },
      { text: "NO 10", callback_data: `q:buy:${row.id}:no:10` },
    ]);
  }
  keyboard.push([
    detail
      ? { text: "⬅️ Volver", callback_data: `q:card:${row.id}` }
      : { text: "📊 Detalles", callback_data: `q:view:${row.id}` },
    { text: "🔄 Actualizar", callback_data: `q:refresh:${row.id}` },
  ]);

  return { text: lines.join("\n"), keyboard };
}

export function renderMarkets(views: MarketView[]): { text: string; keyboard: Keyboard } {
  if (views.length === 0) {
    return { text: "No hay mercados en este grupo todavía. Usa /crear.", keyboard: [] };
  }
  const lines = ["<b>Mercados de este grupo</b>", ""];
  const keyboard: Keyboard = [];
  for (const view of views) {
    const { row, state, stats } = view;
    const status = state.resolved
      ? `resuelto ${state.winner === "yes" ? "SÍ" : "NO"}`
      : state.expired
        ? "cerrado"
        : `${pct(state.price)} SÍ`;
    lines.push(
      `#${row.id} ${escapeHtml(row.question)} — <b>${status}</b> · ${stats.trades} trades`,
    );
    keyboard.push([
      {
        text: `#${row.id} ${row.question.slice(0, 28)}`,
        callback_data: `q:card:${row.id}`,
      },
    ]);
  }
  return { text: lines.join("\n"), keyboard };
}

export function renderPositions(positions: PositionView[], chatId: string): string {
  if (positions.length === 0) {
    return "No tienes posiciones en este grupo. Abre un mercado con /crear o compra en una tarjeta.";
  }
  const lines = ["<b>Tus posiciones</b>", ""];
  for (const p of positions) {
    const result = p.state.resolved
      ? `resuelto ${p.state.winner === "yes" ? "SÍ" : "NO"}`
      : `${pct(p.state.price)} SÍ`;
    lines.push(
      `#${p.row.id} ${escapeHtml(p.row.question)}`,
      `  ${fmt(p.yesQty)} SÍ · ${fmt(p.noQty)} NO · ${result}`,
      `  invertido ${fmt(p.netInvested)} qUSDC · valor ${fmt(p.value)} · PnL ${
        p.pnl >= 0 ? "+" : ""
      }${fmt(p.pnl, 4)} qUSDC`,
      "",
    );
  }
  return lines.join("\n");
}

export function renderLeaderboard(
  rows: Array<{
    userId: number;
    username: string | null;
    firstName: string | null;
    trades: number;
    volume: number;
    fees: number;
  }>,
): string {
  if (rows.length === 0) return "Todavía no hay trades en este grupo.";
  const medals = ["🥇", "🥈", "🥉"];
  const lines = ["<b>Ranking del grupo (por volumen)</b>", ""];
  rows.slice(0, 10).forEach((r, i) => {
    lines.push(
      `${medals[i] ?? `${i + 1}.`} ${escapeHtml(displayName(r.username, r.firstName))} — ` +
        `${fmt(r.volume / 1e6)} qUSDC · ${r.trades} trades`,
    );
  });
  return lines.join("\n");
}

export function renderBalance(user: UserRow, sol: number, collateral: number): string {
  return [
    `<b>Tu cuenta Quiniela</b>`,
    `Wallet: <code>${user.wallet_pubkey}</code>`,
    `Saldo: <b>${fmt(collateral)} qUSDC</b> (prueba, sin valor real)`,
    `Gas: ${fmt(sol, 4)} SOL`,
    "",
    "Usa /posiciones para ver tus mercados y /ayuda para los comandos.",
  ].join("\n");
}

export function renderHelp(): string {
  return [
    "<b>Quiniela — mercados de predicción en tu grupo</b>",
    "",
    "/crear — crear un mercado binario (SÍ/NO)",
    "/mercados — ver mercados del grupo",
    "/posiciones — tus posiciones y PnL",
    "/ranking — ranking del grupo por volumen",
    "/resolver — resolver un mercado cerrado (solo creador)",
    "/saldo — tu saldo de prueba",
    "/cancelar — cancelar la creación en curso",
    "",
    "Todos los montos son qUSDC de devnet. No hay dinero real.",
  ].join("\n");
}

export function renderWelcome(): string {
  return [
    "<b>Bienvenido a Quiniela</b> 🟨",
    "",
    "Mercados de predicción dentro del grupo, en español, sobre Solana devnet.",
    "Cada miembro recibe una wallet custodial de prueba con qUSDC y SOL para operar.",
    "",
    "1. Alguien crea un mercado con /crear.",
    "2. El bot publica la tarjeta con SÍ / NO.",
    "3. Toca un monto para comprar.",
    "4. Al cerrar, el creador resuelve y se paga a los ganadores.",
    "",
    "Usa /ayuda para ver los comandos.",
    "",
    "<i>Devnet: el saldo no tiene valor real.</i>",
  ].join("\n");
}

export function marketRowLine(row: MarketRow): string {
  return `#${row.id} ${escapeHtml(row.question)}`;
}
