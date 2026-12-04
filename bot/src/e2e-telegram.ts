/**
 * Telegram-layer end-to-end test with a fake Bot API.
 *
 *   node dist/e2e-telegram.js
 *
 * It drives the real grammY handlers (wizard, card buttons, commands) and the
 * real pm-AMM on devnet, but intercepts Telegram HTTP calls so no bot token is
 * needed. It creates a market and buys 1 qUSDC of YES.
 */
import { config, requireMasterKey } from "./config";
import { Store } from "./db";
import { MarketService } from "./markets";
import { createBot } from "./bot";
import { fmt, renderCard } from "./ui";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface ApiCall {
  method: string;
  payload: any;
}

function messageUpdate(updateId: number, chatId: number, userId: number, text: string) {
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      date: Math.floor(Date.now() / 1000),
      chat: { id: chatId, type: "private", first_name: "Test" },
      from: { id: userId, is_bot: false, first_name: "Test", username: "selftest" },
      text,
      entities: text.startsWith("/")
        ? [{ type: "bot_command", offset: 0, length: text.split(" ")[0].length }]
        : undefined,
    },
  } as any;
}

function callbackUpdate(
  updateId: number,
  chatId: number,
  userId: number,
  data: string,
  messageId: number,
) {
  return {
    update_id: updateId,
    callback_query: {
      id: `cb-${updateId}`,
      from: { id: userId, is_bot: false, first_name: "Test", username: "selftest" },
      chat_instance: "test",
      data,
      message: {
        message_id: messageId,
        date: Math.floor(Date.now() / 1000),
        chat: { id: chatId, type: "private", first_name: "Test" },
        text: "test",
      },
    },
  } as any;
}

async function main() {
  requireMasterKey();
  const store = new Store(config.dbPath);
  const service = new MarketService(store);
  const bot = createBot(store, service, "123456:TEST_TOKEN");
  const calls: ApiCall[] = [];
  let nextMessageId = 1000;

  bot.api.config.use(async (_prev, method, payload) => {
    const p = payload as any;
    calls.push({ method, payload });
    if (method === "getMe") {
      return {
        ok: true,
        result: {
          id: 123456,
          is_bot: true,
          first_name: "Quiniela Test",
          username: "quiniela_test",
          can_join_groups: true,
          can_read_all_group_messages: true,
          supports_inline_queries: false,
        },
      } as any;
    }
    if (method === "sendMessage") {
      const chatId = Number(p.chat_id);
      return {
        ok: true,
        result: {
          message_id: nextMessageId++,
          date: Math.floor(Date.now() / 1000),
          chat: { id: chatId, type: "private", first_name: "Test" },
          text: p.text ?? "",
        },
      } as any;
    }
    if (method === "editMessageText") {
      return {
        ok: true,
        result: {
          message_id: p.message_id,
          date: Math.floor(Date.now() / 1000),
          chat: { id: Number(p.chat_id), type: "private", first_name: "Test" },
          text: p.text ?? "",
        },
      } as any;
    }
    if (method === "answerCallbackQuery") return { ok: true, result: true } as any;
    if (method === "deleteMessage") return { ok: true, result: true } as any;
    if (method === "setMyCommands") return { ok: true, result: true } as any;
    throw new Error(`unexpected Telegram API method in test: ${method}`);
  });

  const chatId = 900_000_000 + Math.floor(Math.random() * 1_000_000);
  const userId = chatId;
  let updateId = 1;

  await bot.init();

  async function send(text: string) {
    await bot.handleUpdate(messageUpdate(updateId++, chatId, userId, text));
    await sleep(250);
  }

  function lastSend() {
    for (let i = calls.length - 1; i >= 0; i--) {
      if (calls[i].method === "sendMessage") return calls[i];
    }
    throw new Error("no sendMessage call");
  }

  console.log(`chat ${chatId}`);
  console.log("1. /crear");
  await send("/crear");
  console.log("2. question");
  await send("¿Gana el test automatizado?");

  const durationMessage = lastSend().payload as any;
  const durationButtons = durationMessage.reply_markup.inline_keyboard.flat();
  const duration = durationButtons.find((b: any) => b.callback_data === "q:wiz:dur:330");
  if (!duration) throw new Error("duration button not found");
  console.log("3. duration 330s");
  await bot.handleUpdate(
    callbackUpdate(updateId++, chatId, userId, duration.callback_data, durationMessage.message_id),
  );

  console.log("4. rule");
  await send("Gana el equipo local en los 90 minutos reglamentarios.");
  console.log("5. source omitir");
  await send("omitir");

  const confirmMessage = lastSend().payload as any;
  const confirmButtons = confirmMessage.reply_markup.inline_keyboard.flat();
  const create = confirmButtons.find((b: any) => b.callback_data === "q:wiz:create");
  if (!create) throw new Error("create button not found");
  console.log("6. create market");
  await bot.handleUpdate(
    callbackUpdate(updateId++, chatId, userId, create.callback_data, confirmMessage.message_id),
  );
  await sleep(1_000);

  const cardMessage = lastSend().payload as any;
  const cardButtons = cardMessage.reply_markup.inline_keyboard.flat();
  const buy = cardButtons.find((b: any) => b.callback_data.startsWith("q:buy:"));
  if (!buy) throw new Error("buy button not found");

  console.log("7. buy 1 YES");
  await bot.handleUpdate(
    callbackUpdate(updateId++, chatId, userId, buy.callback_data, cardMessage.message_id),
  );
  await sleep(2_500);

  console.log("8. /posiciones");
  await send("/posiciones");
  const positions = lastSend().payload.text;
  console.log("9. /ranking");
  await send("/ranking");
  const ranking = lastSend().payload.text;

  const row = store.listMarketsByChat(String(chatId))[0];
  const view = row ? await service.getView(row) : null;
  const trades = row ? store.marketStats(row.id) : null;

  console.log("\n--- API calls ---");
  for (const call of calls) {
    const desc =
      call.method === "sendMessage"
        ? `sendMessage(${String(call.payload.text).slice(0, 50)}…)`
        : call.method === "editMessageText"
          ? `editMessageText(${String(call.payload.text).slice(0, 50)}…)`
          : call.method;
    console.log(`  ${desc}`);
  }

  console.log("\n--- CARD ---");
  if (view) console.log(renderCard(view).text);

  console.log("\n--- /posiciones ---");
  console.log(positions);

  console.log("\n--- /ranking ---");
  console.log(ranking);

  console.log("\n--- DB ---");
  console.log(`market row #${row?.id} · ${row?.market_pda}`);
  console.log(`trades ${trades?.trades} · buy volume ${fmt((trades?.buyVolume ?? 0) / 1e6)} qUSDC`);

  if (!row || !trades || trades.trades < 1) {
    throw new Error("e2e failed: no market trade recorded");
  }
  console.log("\ne2e telegram ok");
  store.close();
}

main().catch((error) => {
  console.error("e2e telegram failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
