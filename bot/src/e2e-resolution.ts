/**
 * Resolution end-to-end test with a fake Telegram API.
 *
 *   node dist/e2e-resolution.js
 *
 * It resolves the Day 2 test market (#3, already expired) through the real
 * /resolver handler, calls resolveMarket, claims the winning YES tokens for the
 * trader and prints the announcement. No bot token is needed.
 */
import { config } from "./config";
import { Store } from "./db";
import { MarketService } from "./markets";
import { createBot } from "./bot";
import { fmt } from "./ui";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  const store = new Store(config.dbPath);
  const service = new MarketService(store);

  const row = store.getMarketById(3);
  if (!row) throw new Error("market #3 not found; run npm run e2e:telegram first");
  if (row.resolved) {
    console.log("market #3 is already resolved; nothing to do");
    store.close();
    return;
  }
  const creator = store.getUserById(row.creator_user_id);
  if (!creator) throw new Error("creator user not found");
  const chatId = Number(row.chat_id);
  const userId = Number(creator.telegram_id);
  console.log(`market #${row.id} · chat ${chatId} · creator ${userId}`);

  const bot = createBot(store, service, "123456:TEST_TOKEN");
  const calls: Array<{ method: string; payload: any }> = [];
  let nextMessageId = 5000;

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
      return {
        ok: true,
        result: {
          message_id: nextMessageId++,
          date: Math.floor(Date.now() / 1000),
          chat: { id: Number(p.chat_id), type: "private", first_name: "Test" },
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
    throw new Error(`unexpected Telegram API method: ${method}`);
  });

  await bot.init();
  let updateId = 1;

  function lastSend() {
    for (let i = calls.length - 1; i >= 0; i--) {
      if (calls[i].method === "sendMessage") return calls[i];
    }
    throw new Error("no sendMessage");
  }

  console.log("1. /resolver");
  await bot.handleUpdate(messageUpdate(updateId++, chatId, userId, "/resolver"));
  await sleep(300);
  const listMessage = lastSend().payload as any;
  const button = (listMessage.reply_markup.inline_keyboard as any[][])
    .flat()
    .find((b) => b.callback_data === `q:res:${row.id}`);
  if (!button) throw new Error("resolve button not found");

  console.log("2. open confirmation");
  await bot.handleUpdate(
    callbackUpdate(updateId++, chatId, userId, button.callback_data, listMessage.message_id),
  );
  await sleep(300);

  console.log("3. resolve YES + claim");
  await bot.handleUpdate(
    callbackUpdate(updateId++, chatId, userId, `q:res:${row.id}:yes`, listMessage.message_id),
  );

  // Settlement runs in the background: claims are one transaction per winner.
  let claims = store.claimsForUserInChat(creator.id, row.chat_id);
  for (let i = 0; i < 30 && claims.length === 0; i++) {
    await sleep(1_000);
    claims = store.claimsForUserInChat(creator.id, row.chat_id);
  }
  await sleep(1_000);

  const updated = store.getMarketById(row.id)!;
  const view = await service.getView(updated);
  const announcement = lastSend().payload as any;

  console.log("\n--- RESULT ---");
  console.log(`resolved=${updated.resolved} winning_side=${updated.winning_side}`);
  console.log(`claims=${claims.length} · ${fmt(claims.reduce((a, c) => a + c.amount, 0) / 1e6)} qUSDC`);
  console.log(`market state resolved=${view.state.resolved} winner=${view.state.winner}`);
  console.log("\n--- ANNOUNCEMENT ---");
  console.log(announcement.text);

  console.log("\n--- API calls ---");
  for (const call of calls) {
    console.log(
      `  ${call.method}${call.payload?.text ? `(${String(call.payload.text).slice(0, 55)}…)` : ""}`,
    );
  }

  if (!updated.resolved || updated.winning_side !== 1) {
    throw new Error("resolution did not persist");
  }
  if (claims.length < 1) {
    throw new Error("no claim recorded");
  }
  console.log("\ne2e resolution ok");
  store.close();
}

main().catch((error) => {
  console.error("e2e resolution failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
