import { Bot, type Context } from "grammy";
import { config, requireBotToken } from "./config";
import type { MarketRow } from "./db";
import type { Store } from "./db";
import { MarketService } from "./markets";
import {
  displayName,
  escapeHtml,
  fmt,
  formatDate,
  formatDuration,
  renderBalance,
  renderCard,
  renderHelp,
  renderLeaderboard,
  renderMarkets,
  renderPositions,
  renderWelcome,
  timeLeft,
  type Keyboard,
} from "./ui";

type WizardStep = "question" | "duration" | "rule" | "source" | "confirm";

interface Wizard {
  chatId: string;
  userId: string;
  username: string | null;
  firstName: string | null;
  step: WizardStep;
  question?: string;
  rule?: string;
  sourceUrl?: string | null;
  durationSecs?: number;
  startedAt: number;
}

interface UserInput {
  telegramId: string;
  username: string | null;
  firstName: string | null;
}

const DURATIONS: Array<{ label: string; secs: number; test?: boolean }> = [
  { label: "1 hora", secs: 3600 },
  { label: "6 horas", secs: 6 * 3600 },
  { label: "24 horas", secs: 24 * 3600 },
  { label: "48 horas", secs: 48 * 3600 },
  { label: "5 min (prueba)", secs: 330, test: true },
  { label: "Cancelar", secs: 0 },
];

function keyOf(chatId: string, userId: string): string {
  return `${chatId}:${userId}`;
}

function userInput(ctx: Context): UserInput {
  const from = ctx.from;
  if (!from) throw new Error("No user in context");
  return {
    telegramId: String(from.id),
    username: from.username ?? null,
    firstName: from.first_name ?? null,
  };
}

function chatIdOf(ctx: Context): string {
  if (!ctx.chat) throw new Error("No chat in context");
  return String(ctx.chat.id);
}

function errText(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.length > 320 ? `${msg.slice(0, 320)}…` : msg;
}

function isNotModified(error: unknown): boolean {
  return error instanceof Error && /message is not modified/i.test(error.message);
}

const HTML = { parse_mode: "HTML" as const, link_preview_options: { is_disabled: true } };

function markup(keyboard?: Keyboard) {
  return keyboard && keyboard.length > 0 ? { inline_keyboard: keyboard } : undefined;
}

export function createBot(store: Store, service: MarketService, token = requireBotToken()): Bot {
  const bot = new Bot(token);
  const wizards = new Map<string, Wizard>();
  const pendingCards = new Map<number, NodeJS.Timeout>();

  async function reply(ctx: Context, text: string, keyboard?: Keyboard) {
    return ctx.reply(text, { ...HTML, reply_markup: markup(keyboard) });
  }

  async function answer(ctx: Context, text?: string, alert = false) {
    if (!ctx.callbackQuery) return;
    try {
      await ctx.api.answerCallbackQuery(ctx.callbackQuery.id, {
        text: text ? text.slice(0, 190) : undefined,
        show_alert: alert,
      });
    } catch {
      // The callback may have expired; nothing useful to do.
    }
  }

  async function editCallbackMessage(ctx: Context, text: string, keyboard?: Keyboard) {
    const cb = ctx.callbackQuery;
    if (!cb?.message) return;
    try {
      await ctx.api.editMessageText(cb.message.chat.id, cb.message.message_id, text, {
        parse_mode: "HTML",
        reply_markup: markup(keyboard),
      });
    } catch (error) {
      if (!isNotModified(error)) throw error;
    }
  }

  function wizardKey(ctx: Context): string {
    const input = userInput(ctx);
    return keyOf(chatIdOf(ctx), input.telegramId);
  }

  function cleanWizards() {
    const now = Date.now();
    for (const [key, wizard] of wizards) {
      if (now - wizard.startedAt > config.wizardTimeoutMs) {
        wizards.delete(key);
      }
    }
  }

  async function editCardById(rowId: number, detail = false) {
    const row = store.getMarketById(rowId);
    if (!row || !row.card_message_id) return;
    const view = await service.getView(row);
    const { text, keyboard } = renderCard(view, detail);
    try {
      await bot.api.editMessageText(row.chat_id, row.card_message_id, text, {
        ...HTML,
        reply_markup: markup(keyboard),
      });
    } catch (error) {
      if (!isNotModified(error)) {
        console.error(`card edit failed for market ${rowId}:`, errText(error));
      }
    }
  }

  function scheduleCard(rowId: number) {
    const current = pendingCards.get(rowId);
    if (current) clearTimeout(current);
    pendingCards.set(
      rowId,
      setTimeout(() => {
        pendingCards.delete(rowId);
        void editCardById(rowId);
      }, config.cardDebounceMs),
    );
  }

  async function finishResolution(rowId: number, side: "yes" | "no") {
    const row = store.getMarketById(rowId);
    if (!row) return;

    let settle: { winners: number; totalPaid: number; failures: number } | null = null;
    try {
      settle = await service.settleWinners(row, side);
    } catch (error) {
      console.error(`settlement failed for market ${rowId}:`, errText(error));
    }

    await editCardById(rowId);

    const text = [
      `🏁 <b>Mercado #${row.id} resuelto ${side === "yes" ? "SÍ" : "NO"}</b>`,
      escapeHtml(row.question),
      "",
      `Ganadores pagados: <b>${settle?.winners ?? 0}</b> · <b>${fmt(
        settle?.totalPaid ?? 0,
      )} qUSDC</b>`,
      settle?.failures
        ? `⚠️ ${settle.failures} cobros pendientes; se pueden reintentar.`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    try {
      await bot.api.sendMessage(row.chat_id, text, HTML);
    } catch (error) {
      console.error(`resolution announcement failed for market ${rowId}:`, errText(error));
    }
  }

  async function sendCard(ctx: Context, row: MarketRow) {
    const view = await service.getView(row);
    const { text, keyboard } = renderCard(view);
    const message = await reply(ctx, text, keyboard);
    store.setCardMessage(row.id, message.message_id);
    return message;
  }

  async function editCallbackCard(ctx: Context, row: MarketRow, detail: boolean) {
    const cb = ctx.callbackQuery;
    if (!cb?.message) return;
    const view = await service.getView(row);
    const { text, keyboard } = renderCard(view, detail);
    try {
      await ctx.api.editMessageText(cb.message.chat.id, cb.message.message_id, text, {
        ...HTML,
        reply_markup: markup(keyboard),
      });
    } catch (error) {
      if (!isNotModified(error)) throw error;
    }
  }

  function durationKeyboard(): Keyboard {
    const rows: Keyboard = [];
    const visible = DURATIONS.filter((d) => !d.test || config.nodeEnv !== "production");
    for (let i = 0; i < visible.length; i += 3) {
      rows.push(
        visible.slice(i, i + 3).map((d) => ({
          text: d.label,
          callback_data: d.secs === 0 ? "q:wiz:cancel" : `q:wiz:dur:${d.secs}`,
        })),
      );
    }
    return rows;
  }

  function confirmKeyboard(): Keyboard {
    return [
      [
        { text: "✅ Crear mercado", callback_data: "q:wiz:create" },
        { text: "❌ Cancelar", callback_data: "q:wiz:cancel" },
      ],
    ];
  }

  async function startWizard(ctx: Context) {
    cleanWizards();
    const key = wizardKey(ctx);
    if (wizards.has(key)) {
      await reply(ctx, "Ya tienes una creación en curso. Usa /cancelar para empezar de nuevo.");
      return;
    }
    const input = userInput(ctx);
    wizards.set(key, {
      chatId: chatIdOf(ctx),
      userId: input.telegramId,
      username: input.username,
      firstName: input.firstName,
      step: "question",
      startedAt: Date.now(),
    });
    await reply(
      ctx,
      [
        "<b>Nuevo mercado — paso 1/4</b>",
        "Escribe la pregunta binaria (SÍ / NO).",
        "Ejemplo: <i>¿Gana Bolivia el domingo?</i>",
        "",
        "Máximo 64 bytes: los acentos y signos cuentan doble. /cancelar para salir.",
      ].join("\n"),
    );
  }

  async function wizardText(ctx: Context, text: string): Promise<boolean> {
    const key = wizardKey(ctx);
    const wizard = wizards.get(key);
    if (!wizard) return false;

    if (Date.now() - wizard.startedAt > config.wizardTimeoutMs) {
      wizards.delete(key);
      await reply(ctx, "La creación expiró. Usa /crear para empezar de nuevo.");
      return true;
    }

    if (wizard.step === "question") {
      const question = text.replace(/\s+/g, " ").trim();
      const bytes = Buffer.byteLength(question, "utf8");
      if (bytes < 1 || bytes > 64) {
        await reply(
          ctx,
          `La pregunta ocupa ${bytes} bytes y el máximo es 64. Acórtala y vuelve a enviarla.`,
        );
        return true;
      }
      wizard.question = question;
      wizard.step = "duration";
      await reply(ctx, "<b>Paso 2/4</b> ¿Cuándo cierra el mercado?", durationKeyboard());
      return true;
    }

    if (wizard.step === "rule") {
      const rule = text.replace(/\s+/g, " ").trim();
      if (/^(omitir|-)$/i.test(rule)) {
        await reply(
          ctx,
          "La regla es obligatoria: no puedes omitirla. Escribe una regla verificable, por ejemplo: <i>Gana el equipo local en los 90 minutos reglamentarios.</i>",
        );
        return true;
      }
      if (rule.length < 5 || rule.length > 300) {
        await reply(ctx, "La regla debe tener entre 5 y 300 caracteres. Vuelve a enviarla.");
        return true;
      }
      wizard.rule = rule;
      wizard.step = "source";
      await reply(
        ctx,
        "<b>Paso 4/4</b> Envía una URL de fuente para verificar el resultado, o escribe <code>omitir</code>. La fuente es opcional.",
      );
      return true;
    }

    if (wizard.step === "source") {
      const value = text.trim();
      if (value.toLowerCase() === "omitir" || value === "-") {
        wizard.sourceUrl = null;
      } else {
        try {
          const url = new URL(value);
          if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("protocol");
          if (value.length > 300) throw new Error("long");
          wizard.sourceUrl = value;
        } catch {
          await reply(ctx, "Esa URL no es válida. Envía una URL http(s) o escribe <code>omitir</code>.");
          return true;
        }
      }
      wizard.step = "confirm";
      const closes = new Date((Math.floor(Date.now() / 1000) + (wizard.durationSecs ?? 0)) * 1000);
      await reply(
        ctx,
        [
          "<b>Confirmar mercado</b>",
          "",
          `Pregunta: <b>${escapeHtml(wizard.question ?? "")}</b>`,
          `Cierra: ${formatDate(Math.floor(closes.getTime() / 1000))} (${config.timezoneLabel}) · en ${formatDuration(
            wizard.durationSecs ?? 0,
          )}`,
          `Regla: ${escapeHtml(wizard.rule ?? "")}`,
          `Fuente: ${wizard.sourceUrl ? escapeHtml(wizard.sourceUrl) : "sin fuente"}`,
          `Liquidez inicial: ${fmt(config.seedUsdc)} qUSDC (la pone Quiniela)`,
          "",
          "Al crear, el mercado queda abierto para todo el grupo.",
        ].join("\n"),
        confirmKeyboard(),
      );
      return true;
    }

    if (wizard.step === "confirm") {
      await reply(ctx, "Usa los botones de arriba: ✅ Crear mercado o ❌ Cancelar.");
      return true;
    }

    await reply(ctx, "Usa los botones de duración que envié arriba.");
    return true;
  }

  async function confirmWizard(ctx: Context) {
    const key = wizardKey(ctx);
    const wizard = wizards.get(key);
    if (!wizard || wizard.step !== "confirm" || !wizard.question || !wizard.rule || !wizard.durationSecs) {
      await answer(ctx, "La creación ya no está activa. Usa /crear.", true);
      return;
    }

    try {
      const { row } = await service.createMarket({
        chatId: wizard.chatId,
        creatorTelegramId: wizard.userId,
        creatorUsername: wizard.username,
        creatorFirstName: wizard.firstName,
        question: wizard.question,
        rule: wizard.rule,
        sourceUrl: wizard.sourceUrl ?? null,
        durationSecs: wizard.durationSecs,
      });
      wizards.delete(key);

      try {
        await editCallbackMessage(ctx, `✅ Mercado <b>#${row.id}</b> creado.`);
      } catch {
        // The confirmation message may be gone; the card still matters.
      }

      await sendCard(ctx, row);
      await answer(ctx, "Mercado creado");
    } catch (error) {
      console.error("create market failed:", errText(error));
      await answer(ctx, `No se pudo crear: ${errText(error)}`, true);
    }
  }

  async function buyFromCallback(ctx: Context, data: string) {
    const [, , rowIdRaw, sideRaw, amountRaw] = data.split(":");
    const rowId = Number(rowIdRaw);
    const side = sideRaw === "yes" ? "yes" : sideRaw === "no" ? "no" : null;
    const amount = Number(amountRaw);
    if (!Number.isInteger(rowId) || !side || !Number.isFinite(amount)) {
      await answer(ctx, "Botón inválido.", true);
      return;
    }

    const row = store.getMarketById(rowId);
    if (!row) {
      await answer(ctx, "Mercado no encontrado.", true);
      return;
    }

    const input = userInput(ctx);
    try {
      const result = await service.buy({
        marketRowId: row.id,
        telegramId: input.telegramId,
        username: input.username,
        firstName: input.firstName,
        side,
        amountUsdc: amount,
      });
      await answer(
        ctx,
        `✅ Compraste ${fmt(amount)} ${side === "yes" ? "SÍ" : "NO"} · recibiste ${fmt(
          result.amountOutMicro / 1e6,
        )} tokens`,
      );
      scheduleCard(row.id);
    } catch (error) {
      console.error(`buy failed for market ${row.id}:`, errText(error));
      await answer(ctx, errText(error), true);
    }
  }

  // ---- commands ----------------------------------------------------------

  bot.command("start", async (ctx) => {
    if (ctx.chat?.type === "private") {
      try {
        const input = userInput(ctx);
        const { user } = await service.ensureUser(input);
        const balances = await service.balances(user);
        await reply(
          ctx,
          `${renderWelcome()}\n\n${renderBalance(user, balances.sol, balances.collateral)}`,
        );
      } catch (error) {
        await reply(ctx, `⚠️ ${escapeHtml(errText(error))}`);
      }
      return;
    }
    await reply(
      ctx,
      "🟨 <b>Quiniela</b>\nUsa /crear para abrir un mercado o toca los botones de una tarjeta para operar.\n/ayuda para ver los comandos.",
    );
  });

  bot.command("ayuda", async (ctx) => {
    await reply(ctx, renderHelp());
  });

  bot.command("help", async (ctx) => {
    await reply(ctx, renderHelp());
  });

  bot.command("saldo", async (ctx) => {
    try {
      const input = userInput(ctx);
      const { user } = await service.ensureUser(input);
      const balances = await service.balances(user);
      await reply(ctx, renderBalance(user, balances.sol, balances.collateral));
    } catch (error) {
      await reply(ctx, `⚠️ ${escapeHtml(errText(error))}`);
    }
  });

  bot.command("crear", async (ctx) => {
    await startWizard(ctx);
  });

  bot.command("cancelar", async (ctx) => {
    const key = wizardKey(ctx);
    if (wizards.delete(key)) {
      await reply(ctx, "Creación cancelada.");
    } else {
      await reply(ctx, "No hay una creación en curso.");
    }
  });

  bot.command("mercados", async (ctx) => {
    try {
      const views = await service.listViews(chatIdOf(ctx));
      const { text, keyboard } = renderMarkets(views);
      await reply(ctx, text, keyboard);
    } catch (error) {
      await reply(ctx, `⚠️ ${escapeHtml(errText(error))}`);
    }
  });

  bot.command("posiciones", async (ctx) => {
    try {
      const input = userInput(ctx);
      const { user } = await service.ensureUser(input);
      const positions = await service.positions(user, chatIdOf(ctx));
      const suffix =
        ctx.chat?.type === "private"
          ? ""
          : "\n\n<i>Consejo: usa /posiciones en privado para no compartir tus posiciones con el grupo.</i>";
      await reply(ctx, `${renderPositions(positions, chatIdOf(ctx))}${suffix}`);
    } catch (error) {
      await reply(ctx, `⚠️ ${escapeHtml(errText(error))}`);
    }
  });

  bot.command("ranking", async (ctx) => {
    try {
      const rows = service.leaderboard(chatIdOf(ctx));
      await reply(ctx, renderLeaderboard(rows));
    } catch (error) {
      await reply(ctx, `⚠️ ${escapeHtml(errText(error))}`);
    }
  });

  bot.command("resolver", async (ctx) => {
    try {
      const input = userInput(ctx);
      const user = store.getUserByTelegramId(input.telegramId);
      if (!user) {
        await reply(
          ctx,
          "Todavía no tienes cuenta. Compra en un mercado o usa /start en privado.",
        );
        return;
      }
      const now = Math.floor(Date.now() / 1000);
      const rows = store
        .listMarketsByChat(chatIdOf(ctx))
        .filter((m) => m.creator_user_id === user.id && !m.resolved);

      if (rows.length === 0) {
        await reply(ctx, "No tienes mercados pendientes de resolver.");
        return;
      }

      const keyboard: Keyboard = rows.slice(0, 12).map((m) => [
        {
          text: `#${m.id} ${m.question.slice(0, 24)} · ${
            m.end_ts <= now ? "cerrado" : `cierra en ${timeLeft(m.end_ts)}`
          }`,
          callback_data: `q:res:${m.id}`,
        },
      ]);
      await reply(
        ctx,
        "<b>Tus mercados</b>\nElige uno para resolverlo. Si todavía no cerró, el bot te avisará. Solo el creador puede hacerlo.",
        keyboard,
      );
    } catch (error) {
      await reply(ctx, `⚠️ ${escapeHtml(errText(error))}`);
    }
  });

  // ---- wizard text -------------------------------------------------------

  bot.on("message:text", async (ctx) => {
    const text = ctx.message.text.trim();
    if (text.startsWith("/")) return;
    try {
      await wizardText(ctx, text);
    } catch (error) {
      console.error("wizard text failed:", errText(error));
      await reply(ctx, `⚠️ ${escapeHtml(errText(error))}`);
    }
  });

  // ---- callbacks ---------------------------------------------------------

  bot.on("callback_query:data", async (ctx) => {
    const data = ctx.callbackQuery.data;
    try {
      if (data.startsWith("q:wiz:dur:")) {
        const key = wizardKey(ctx);
        const wizard = wizards.get(key);
        const secs = Number(data.split(":")[3]);
        if (!wizard || wizard.step !== "duration" || !Number.isFinite(secs)) {
          await answer(ctx, "Ese paso ya no está activo.", true);
          return;
        }
        wizard.durationSecs = secs;
        wizard.step = "rule";
        await editCallbackMessage(
          ctx,
          [
            `Duración: <b>${formatDuration(secs)}</b>`,
            "",
            "<b>Paso 3/4</b> Escribe la regla de resolución (obligatoria).",
            "Debe ser verificable por cualquiera. Ej: <i>Gana Bolivia en los 90 minutos reglamentarios según ESPN.</i>",
            "Máximo 300 caracteres.",
          ].join("\n"),
        );
        await answer(ctx);
        return;
      }

      if (data === "q:wiz:create") {
        await confirmWizard(ctx);
        return;
      }

      if (data === "q:wiz:cancel") {
        const key = wizardKey(ctx);
        wizards.delete(key);
        await editCallbackMessage(ctx, "❌ Creación cancelada.");
        await answer(ctx, "Cancelado");
        return;
      }

      if (data.startsWith("q:res:")) {
        if (data === "q:res:cancel") {
          await editCallbackMessage(ctx, "❌ Resolución cancelada.");
          await answer(ctx, "Cancelado");
          return;
        }

        const parts = data.split(":");
        const rowId = Number(parts[2]);
        const side = parts[3];
        const row = store.getMarketById(rowId);
        const input = userInput(ctx);
        const user = store.getUserByTelegramId(input.telegramId);

        if (!row) {
          await answer(ctx, "Mercado no encontrado.", true);
          return;
        }
        if (!user || row.creator_user_id !== user.id) {
          await answer(ctx, "Solo el creador puede resolver este mercado.", true);
          return;
        }
        if (row.resolved) {
          await answer(ctx, "Este mercado ya está resuelto.", true);
          return;
        }
        if (row.end_ts > Math.floor(Date.now() / 1000)) {
          await answer(ctx, `El mercado todavía no cerró: faltan ${timeLeft(row.end_ts)}.`, true);
          return;
        }

        if (side !== "yes" && side !== "no") {
          await editCallbackMessage(
            ctx,
            [
              `<b>Resolver mercado #${row.id}</b>`,
              escapeHtml(row.question),
              "",
              `Cierra: ${formatDate(row.end_ts)} (${config.timezoneLabel})`,
              `Regla: ${escapeHtml(row.rule)}`,
              "",
              "¿Ganó SÍ o NO? Esta acción paga a los ganadores y no se puede deshacer.",
            ].join("\n"),
            [
              [
                { text: "✅ Resolver SÍ", callback_data: `q:res:${row.id}:yes` },
                { text: "✅ Resolver NO", callback_data: `q:res:${row.id}:no` },
              ],
              [{ text: "❌ Cancelar", callback_data: "q:res:cancel" }],
            ],
          );
          await answer(ctx);
          return;
        }

        try {
          const { sig } = await service.resolve(row, side, user);
          console.log(
            `market ${row.id} resolved ${side} · https://solscan.io/tx/${sig}?cluster=devnet`,
          );
          await editCallbackMessage(
            ctx,
            `✅ Mercado #${row.id} resuelto ${side === "yes" ? "SÍ" : "NO"}.\nPagando ganadores…`,
          );
          await answer(ctx, "Resuelto. Pagando ganadores…");
          void finishResolution(row.id, side);
        } catch (error) {
          await answer(ctx, errText(error), true);
        }
        return;
      }

      if (data.startsWith("q:buy:")) {
        await buyFromCallback(ctx, data);
        return;
      }

      if (data.startsWith("q:view:") || data.startsWith("q:card:") || data.startsWith("q:refresh:")) {
        const [, action, rowIdRaw] = data.split(":");
        const row = store.getMarketById(Number(rowIdRaw));
        if (!row) {
          await answer(ctx, "Mercado no encontrado.", true);
          return;
        }
        await editCallbackCard(ctx, row, action === "view");
        await answer(ctx, action === "refresh" ? "Actualizado" : undefined);
        return;
      }

      await answer(ctx);
    } catch (error) {
      console.error("callback failed:", errText(error));
      await answer(ctx, `Error: ${errText(error)}`, true);
    }
  });

  bot.catch(async (err) => {
    console.error("bot error:", err.error);
    try {
      if (err.ctx.callbackQuery) {
        await err.ctx.api.answerCallbackQuery(err.ctx.callbackQuery.id, {
          text: "Error inesperado. Intenta de nuevo.",
          show_alert: true,
        });
      } else {
        await err.ctx.reply("⚠️ Error inesperado. Intenta de nuevo.");
      }
    } catch {
      // ignore
    }
  });

  return bot;
}

export async function setBotCommands(bot: Bot): Promise<void> {
  await bot.api.setMyCommands([
    { command: "crear", description: "Crear un mercado binario" },
    { command: "mercados", description: "Ver mercados del grupo" },
    { command: "posiciones", description: "Tus posiciones y PnL" },
    { command: "ranking", description: "Ranking del grupo" },
    { command: "resolver", description: "Resolver un mercado cerrado" },
    { command: "saldo", description: "Tu saldo de prueba" },
    { command: "ayuda", description: "Comandos y ayuda" },
  ]);
}
