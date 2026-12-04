import { Store } from "./db";
import { MarketService } from "./markets";
import { createBot, setBotCommands } from "./bot";
import { config, requireMasterKey } from "./config";
import { builderStatus } from "./solana";

async function main() {
  requireMasterKey();
  const store = new Store(config.dbPath);
  const service = new MarketService(store);
  const bot = createBot(store, service);

  await setBotCommands(bot);

  try {
    const status = await builderStatus();
    console.log(
      `builder ${status.pubkey} · ${status.sol.toFixed(4)} SOL · ${status.collateral.toFixed(2)} qUSDC · mintAuthority=${status.isMintAuthority}`,
    );
    if (!status.isMintAuthority) {
      console.warn(
        "WARNING: the builder is not the mint authority. New users cannot be funded automatically.",
      );
    }
    if (status.sol < 0.1) {
      console.warn("WARNING: builder SOL is low. Fund it before onboarding users.");
    }
  } catch (error) {
    console.warn("could not read builder status:", error instanceof Error ? error.message : error);
  }

  const me = await bot.api.getMe();
  console.log(`Quiniela bot @${me.username} started on ${config.rpcUrl} (${config.nodeEnv})`);

  process.once("SIGINT", () => void bot.stop());
  process.once("SIGTERM", () => void bot.stop());

  try {
    await bot.start({
      onStart: (info) => console.log(`long polling as @${info.username}`),
    });
  } finally {
    store.close();
    console.log("stopped");
  }
}

main().catch((error) => {
  console.error("fatal:", error instanceof Error ? error.message : error);
  process.exit(1);
});
