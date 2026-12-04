import fs from "fs";
import os from "os";
import path from "path";
import dotenv from "dotenv";
import { PublicKey } from "@solana/web3.js";

// The repo keeps a single .env at the root. When the bot runs from bot/ or from
// the repo root, resolve the same file so there is no "works on my machine".
const repoRoot = path.resolve(__dirname, "../..");
const rootEnv = path.join(repoRoot, ".env");
if (fs.existsSync(rootEnv)) {
  dotenv.config({ path: rootEnv });
} else {
  dotenv.config();
}

function env(name: string, fallback = ""): string {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
}

function numEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(`${name} must be a non-negative number, got "${raw}"`);
  }
  return n;
}

function expandHome(p: string): string {
  return p.startsWith("~/") ? path.join(os.homedir(), p.slice(2)) : p;
}

function resolvePath(p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(repoRoot, p);
}

function pubkeyEnv(name: string, fallback: string): PublicKey {
  const raw = env(name, fallback);
  try {
    return new PublicKey(raw);
  } catch {
    throw new Error(`${name} is not a valid Solana public key: "${raw}"`);
  }
}

export const config = {
  repoRoot,
  telegramBotToken: env("TELEGRAM_BOT_TOKEN"),
  rpcUrl: env("SOLANA_RPC_URL", "https://api.devnet.solana.com"),
  programId: pubkeyEnv("PROGRAM_ID", "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y"),
  // qUSDC mint created by the Day 1 spike. The builder wallet is its mint authority.
  collateralMint: pubkeyEnv("COLLATERAL_MINT", "8dr1yHbsYgNqdticFZPZpxAY44C5igD6gtAhG8eDCBCa"),
  builderWalletPath: expandHome(
    env("BUILDER_WALLET_PATH", path.join(os.homedir(), ".config", "quiniela", "devnet-wallet.json")),
  ),
  walletMasterKey: env("WALLET_MASTER_KEY"),
  dbPath: resolvePath(env("DATABASE_URL", "data/quiniela.db")),
  seedUsdc: numEnv("SEED_USDC", 20),
  userFundSol: numEnv("USER_FUND_SOL", 0.02),
  userFundUsdc: numEnv("USER_FUND_USDC", 100),
  maxTradeUsdc: numEnv("MAX_TRADE_USDC", 10),
  dailyUserLimitUsdc: numEnv("DAILY_USER_LIMIT_USDC", 200),
  cardDebounceMs: numEnv("CARD_DEBOUNCE_MS", 1500),
  wizardTimeoutMs: numEnv("WIZARD_TIMEOUT_MS", 10 * 60 * 1000),
  timezone: env("TIMEZONE", "America/La_Paz"),
  timezoneLabel: env("TIMEZONE_LABEL", "Bolivia"),
  nodeEnv: env("NODE_ENV", "development"),
  logLevel: env("LOG_LEVEL", "info"),
} as const;

export function requireBotToken(): string {
  if (!config.telegramBotToken) {
    throw new Error(
      "TELEGRAM_BOT_TOKEN is missing. Create a bot with @BotFather and add the token to .env.",
    );
  }
  return config.telegramBotToken;
}

export function requireMasterKey(): Buffer {
  if (!config.walletMasterKey) {
    throw new Error(
      "WALLET_MASTER_KEY is missing. Generate one with: openssl rand -base64 32",
    );
  }
  const key = Buffer.from(config.walletMasterKey, "base64");
  if (key.length !== 32) {
    throw new Error(
      `WALLET_MASTER_KEY must be 32 bytes base64 (got ${key.length}). Generate one with: openssl rand -base64 32`,
    );
  }
  return key;
}
