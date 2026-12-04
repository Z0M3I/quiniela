/**
 * Quiniela — Day 1 spike, part 2: wait for expiry, resolve, pay the winner.
 *
 * Run after e2e-create.js:
 *   node dist/e2e-resolve.js
 *
 * It waits until the market's endTs, resolves YES with the creator wallet,
 * then the trader wallet claims its winning YES tokens and the creator claims
 * LP residuals. Every step is a real devnet transaction.
 */
import fs from "fs";
import os from "os";
import path from "path";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import { marketState } from "./pm-amm-helpers";

const RPC = process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey(
  process.env.PROGRAM_ID || "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y",
);
const CONFIG_DIR = path.join(os.homedir(), ".config", "quiniela");
const BUILDER_KEY = process.env.WALLET || path.join(CONFIG_DIR, "devnet-wallet.json");
const TRADER_KEY = path.join(CONFIG_DIR, "trader-wallet.json");
const STATE_FILE = path.join(__dirname, "..", ".state.json");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const txLink = (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`;

function load(file: string): Keypair {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8"))));
}

async function tokenUi(conn: Connection, ata: PublicKey): Promise<string> {
  try {
    return (await conn.getTokenAccountBalance(ata)).value.uiAmountString ?? "0";
  } catch {
    return "0 (cuenta cerrada)";
  }
}

async function main() {
  if (!fs.existsSync(STATE_FILE)) {
    throw new Error(`missing ${STATE_FILE}; run e2e-create.js first`);
  }
  const state = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  const market = new PublicKey(state.marketPda);
  const collateralMint = new PublicKey(state.collateralMint);
  const conn = new Connection(RPC, "confirmed");
  const builder = load(BUILDER_KEY);
  const trader = load(TRADER_KEY);

  const builderProvider = new AnchorProvider(conn, new Wallet(builder), {
    commitment: "confirmed",
  });
  const client = PmAmmClient.fromProvider(builderProvider, PROGRAM_ID, collateralMint);
  const traderProvider = new AnchorProvider(conn, new Wallet(trader), {
    commitment: "confirmed",
  });
  const traderClient = PmAmmClient.fromProvider(traderProvider, PROGRAM_ID, collateralMint);

  let m = (await client.fetchMarket(market))!;
  let s = marketState(m);
  console.log(`market ${market.toBase58()}`);
  console.log(`resolved=${s.resolved} winner=${s.winner ?? "—"} closes in ${s.secondsLeft}s`);

  // Wait for expiry. The program only allows resolution after endTs.
  while (s.secondsLeft > 0) {
    const wait = Math.min(s.secondsLeft + 2, 30);
    console.log(`waiting ${wait}s…`);
    await sleep(wait * 1000);
    m = (await client.fetchMarket(market))!;
    s = marketState(m);
  }

  const yesAta = getAssociatedTokenAddressSync(client.yesMint(market), trader.publicKey);
  const noAta = getAssociatedTokenAddressSync(client.noMint(market), trader.publicKey);
  const yesBefore = await tokenUi(conn, yesAta);
  const noBefore = await tokenUi(conn, noAta);
  console.log(`trader before claim: ${yesBefore} YES / ${noBefore} NO`);

  const resolveSig = await client.send.resolveMarket(market, "yes");
  console.log(`resolve YES · ${txLink(resolveSig)}`);
  await sleep(1_500);

  const claimSig = await traderClient.send.claimWinnings(market);
  console.log(`claim winnings · ${txLink(claimSig)}`);
  await sleep(1_500);

  let lpSig: string | null = null;
  try {
    lpSig = await client.send.claimLpResiduals(market);
    console.log(`claim LP residuals · ${txLink(lpSig)}`);
  } catch (e) {
    console.log(`LP residual claim skipped: ${(e as Error).message.split("\n")[0]}`);
  }

  // Save the proof before any read-only formatting can fail.
  state.resolveSig = resolveSig;
  state.claimSig = claimSig;
  state.lpSig = lpSig;
  state.resolvedAt = new Date().toISOString();
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
  console.log(`state updated: ${STATE_FILE}`);

  m = (await client.fetchMarket(market))!;
  s = marketState(m);
  console.log(`\nfinal: resolved=${s.resolved} winner=${s.winner}`);
  console.log(`trader YES after claim: ${await tokenUi(conn, yesAta)}`);

  const builderAta = getAssociatedTokenAddressSync(collateralMint, builder.publicKey);
  const traderAta = getAssociatedTokenAddressSync(collateralMint, trader.publicKey);
  console.log(`builder qUSDC: ${await tokenUi(conn, builderAta)}`);
  console.log(`trader  qUSDC: ${await tokenUi(conn, traderAta)}`);
  console.log(`builder SOL:   ${((await conn.getBalance(builder.publicKey)) / LAMPORTS_PER_SOL).toFixed(4)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
