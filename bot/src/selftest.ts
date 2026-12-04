/**
 * End-to-end test of the bot's service layer, without Telegram.
 *
 *   node dist/selftest.js
 *
 * It creates a test user, funds their custodial wallet, creates a 5.5-minute
 * market, buys YES from a card-sized amount and prints the card. It leaves the
 * market open (resolution is the next task).
 */
import { config, requireMasterKey } from "./config";
import { Store } from "./db";
import { MarketService } from "./markets";
import { fmt, renderCard, renderLeaderboard, renderPositions } from "./ui";

async function main() {
  requireMasterKey();
  const store = new Store(config.dbPath);
  const service = new MarketService(store);
  const stamp = Date.now();
  const chatId = `selftest:${stamp}`;
  const telegramId = `selftest:${stamp}`;

  try {
    console.log("1. creating custodial wallet + funding…");
    const { user } = await service.ensureUser({
      telegramId,
      username: "selftest",
      firstName: "Selftest",
    });
    const balances = await service.balances(user);
    console.log(`   wallet ${user.wallet_pubkey}`);
    console.log(`   ${balances.collateral.toFixed(2)} qUSDC · ${balances.sol.toFixed(4)} SOL`);

    console.log("2. creating market…");
    const { row, signature } = await service.createMarket({
      chatId,
      creatorTelegramId: telegramId,
      creatorUsername: "selftest",
      creatorFirstName: "Selftest",
      question: "¿Gana el equipo de prueba?",
      rule: "Gana el equipo local en los 90 minutos reglamentarios.",
      sourceUrl: "https://example.com/resultado",
      durationSecs: 330,
    });
    console.log(`   market #${row.id} ${row.market_pda}`);
    console.log(`   create https://solscan.io/tx/${signature}?cluster=devnet`);

    console.log("3. buying 1 qUSDC of YES…");
    const buy = await service.buy({
      marketRowId: row.id,
      telegramId,
      username: "selftest",
      firstName: "Selftest",
      side: "yes",
      amountUsdc: 1,
    });
    console.log(
      `   ${fmt(buy.amountOutMicro / 1e6, 4)} YES · fee ${fmt(buy.feeMicro / 1e6, 4)} qUSDC`,
    );
    console.log(`   swap https://solscan.io/tx/${buy.sig}?cluster=devnet`);

    const view = await service.getView(row);
    console.log("\n--- CARD ---\n");
    console.log(renderCard(view).text);
    console.log("\n--- /posiciones ---\n");
    const positions = await service.positions(user, chatId);
    console.log(renderPositions(positions, chatId));
    console.log("\n--- /ranking ---\n");
    console.log(renderLeaderboard(service.leaderboard(chatId)));
    console.log("\nselftest ok");
  } finally {
    store.close();
  }
}

main().catch((error) => {
  console.error("selftest failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
