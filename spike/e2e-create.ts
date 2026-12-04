/**
 * Quiniela — Day 1 spike, part 1: create a market and trade both sides.
 *
 * What it proves:
 *  - We can create an SPL collateral mint (qUSDC, 6 decimals) on devnet.
 *  - The pm-AMM program accepts ANY SPL mint as collateral (verified in source).
 *  - A creator wallet seeds a binary market and a separate trader wallet buys
 *    YES, buys NO and sells YES through the real pm-AMM program.
 *
 * This is deliberately NOT the bot. It is the integration harness.
 *
 * Run:
 *   cd spike && npx tsc && node dist/e2e-create.js
 */
import fs from "fs";
import os from "os";
import path from "path";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import {
  createMint,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  transfer,
} from "@solana/spl-token";
import { PmAmmClient, PROTOCOL_DAO } from "@pm-amm/sdk";
import { marketState, minOutput, quoteSwap } from "./pm-amm-helpers";

const RPC = process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey(
  process.env.PROGRAM_ID || "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y",
);
const CONFIG_DIR = path.join(os.homedir(), ".config", "quiniela");
const BUILDER_KEY = process.env.WALLET || path.join(CONFIG_DIR, "devnet-wallet.json");
const TRADER_KEY = path.join(CONFIG_DIR, "trader-wallet.json");
const STATE_FILE = path.join(__dirname, "..", ".state.json");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sol = (n: number) => (n / LAMPORTS_PER_SOL).toFixed(4);
const txLink = (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`;

function loadOrCreate(file: string): Keypair {
  if (fs.existsSync(file)) {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8"))));
  }
  const kp = Keypair.generate();
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  console.log(`created ${file} (devnet only — never reuse on mainnet)`);
  return kp;
}

async function sendSol(conn: Connection, from: Keypair, to: PublicKey, amount: number) {
  const tx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: from.publicKey,
      toPubkey: to,
      lamports: amount,
    }),
  );
  const sig = await conn.sendTransaction(tx, [from]);
  await conn.confirmTransaction(sig, "confirmed");
  return sig;
}

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const builder = loadOrCreate(BUILDER_KEY);
  const trader = loadOrCreate(TRADER_KEY);

  console.log(`RPC      ${RPC}`);
  console.log(`builder  ${builder.publicKey.toBase58()}`);
  console.log(`trader   ${trader.publicKey.toBase58()}`);

  const builderSol = await conn.getBalance(builder.publicKey);
  console.log(`builder SOL ${sol(builderSol)}`);
  if (builderSol < 0.05 * LAMPORTS_PER_SOL) {
    console.error("\nBLOCKED: the builder wallet needs devnet SOL for rent and fees.");
    console.error(`Fund ${builder.publicKey.toBase58()} with at least 0.1 devnet SOL.`);
    console.error("Options: https://faucet.solana.com or send from Phantom (devnet).");
    process.exit(2);
  }

  // --- collateral mint -----------------------------------------------------
  // Reuse the mint from a previous run when it exists; otherwise create qUSDC.
  let collateralMint: PublicKey;
  if (process.env.COLLATERAL_MINT) {
    collateralMint = new PublicKey(process.env.COLLATERAL_MINT);
    console.log(`collateral (env) ${collateralMint.toBase58()}`);
  } else if (fs.existsSync(STATE_FILE)) {
    const prev = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    if (prev.collateralMint) {
      collateralMint = new PublicKey(prev.collateralMint);
      console.log(`collateral (cached) ${collateralMint.toBase58()}`);
    } else {
      collateralMint = await createMint(conn, builder, builder.publicKey, null, 6);
      console.log(`collateral (new qUSDC) ${collateralMint.toBase58()}`);
    }
  } else {
    collateralMint = await createMint(conn, builder, builder.publicKey, null, 6);
    console.log(`collateral (new qUSDC) ${collateralMint.toBase58()}`);
  }

  const builderAta = await getOrCreateAssociatedTokenAccount(
    conn,
    builder,
    collateralMint,
    builder.publicKey,
  );
  const builderBal = Number((await conn.getTokenAccountBalance(builderAta.address)).value.uiAmount);
  if (builderBal < 1_000) {
    const sig = await mintTo(
      conn,
      builder,
      collateralMint,
      builderAta.address,
      builder,
      10_000_000_000, // 10,000 qUSDC
    );
    console.log(`minted 10,000 qUSDC to builder · ${txLink(sig)}`);
  }

  // The pm-AMM pays 50% of the 2% fee to the protocol DAO, so its ATA for this
  // collateral mint must exist. Anyone can create it; nobody needs the DAO key.
  const daoAta = await getOrCreateAssociatedTokenAccount(
    conn,
    builder,
    collateralMint,
    PROTOCOL_DAO,
    true, // the DAO address is off-curve
  );
  console.log(`DAO fee ATA ${daoAta.address.toBase58()}`);

  // --- fund the trader -----------------------------------------------------
  const traderSol = await conn.getBalance(trader.publicKey);
  if (traderSol < 0.01 * LAMPORTS_PER_SOL) {
    const sig = await sendSol(conn, builder, trader.publicKey, 0.02 * LAMPORTS_PER_SOL);
    console.log(`funded trader with 0.02 SOL · ${txLink(sig)}`);
  }
  const traderAta = await getOrCreateAssociatedTokenAccount(
    conn,
    builder,
    collateralMint,
    trader.publicKey,
  );
  const traderBal = Number((await conn.getTokenAccountBalance(traderAta.address)).value.uiAmount);
  if (traderBal < 50) {
    const sig = await transfer(
      conn,
      builder,
      builderAta.address,
      traderAta.address,
      builder,
      100_000_000, // 100 qUSDC
    );
    console.log(`funded trader with 100 qUSDC · ${txLink(sig)}`);
  }

  // --- create the market ---------------------------------------------------
  const provider = new AnchorProvider(conn, new Wallet(builder), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, collateralMint);
  const traderProvider = new AnchorProvider(conn, new Wallet(trader), {
    commitment: "confirmed",
  });
  const traderClient = PmAmmClient.fromProvider(traderProvider, PROGRAM_ID, collateralMint);

  const { marketId, marketPda, signature: createSig } = await client.send.createMarket({
    name: `Quiniela spike ${new Date().toISOString().slice(0, 16)}`,
    durationSecs: 330, // > 300s minimum, leaves 30s of margin
    initialPriceBps: 5000,
    depositUsdc: 50,
  });
  const market = new PublicKey(marketPda);
  console.log(`\nmarket   ${marketPda}  (id ${marketId})`);
  console.log(`create   ${txLink(createSig)}`);

  const before = marketState((await client.fetchMarket(market))!);
  console.log(`YES seed ${(before.price * 100).toFixed(2)}% · closes in ${before.secondsLeft}s`);

  // --- trades --------------------------------------------------------------
  const trades: Array<Record<string, unknown>> = [];
  async function trade(
    label: string,
    direction: "usdcToYes" | "usdcToNo" | "yesToUsdc" | "noToUsdc",
    amountIn: number,
  ) {
    const m = await traderClient.fetchMarket(market);
    if (!m) throw new Error("market not found");
    const q = quoteSwap(m, direction, amountIn);
    const minOut = minOutput(q, 100); // 1% slippage
    const sig = await traderClient.send.swap(market, direction, amountIn, minOut);
    await sleep(1_200);
    const s = marketState((await traderClient.fetchMarket(market))!);
    console.log(
      `${label.padEnd(14)} in ${(amountIn / 1e6).toFixed(2)} → out ${(q.out / 1e6).toFixed(4)} ` +
        `(fee ${(q.fee / 1e6).toFixed(4)}) · YES ${(s.price * 100).toFixed(2)}%`,
    );
    console.log(`  ${txLink(sig)}`);
    trades.push({ label, direction, amountIn, quoteOut: q.out, fee: q.fee, minOut, sig });
  }

  await trade("buy YES 5", "usdcToYes", 5_000_000);
  await trade("buy NO 2", "usdcToNo", 2_000_000);
  await trade("sell YES 1", "yesToUsdc", 1_000_000);

  const m = (await client.fetchMarket(market))!;
  const s = marketState(m);
  const yesAta = getAssociatedTokenAddressSync(client.yesMint(market), trader.publicKey);
  const noAta = getAssociatedTokenAddressSync(client.noMint(market), trader.publicKey);
  const yesBal = Number((await conn.getTokenAccountBalance(yesAta)).value.uiAmount);
  const noBal = Number((await conn.getTokenAccountBalance(noAta)).value.uiAmount);

  console.log(`\nfinal YES price ${(s.price * 100).toFixed(2)}%`);
  console.log(`trader has ${yesBal.toFixed(4)} YES / ${noBal.toFixed(4)} NO`);
  console.log(`market ends at ${new Date(m.endTs.toNumber() * 1000).toISOString()} (unix ${m.endTs})`);

  fs.writeFileSync(
    STATE_FILE,
    JSON.stringify(
      {
        network: "devnet",
        rpc: RPC,
        programId: PROGRAM_ID.toBase58(),
        collateralMint: collateralMint.toBase58(),
        creator: builder.publicKey.toBase58(),
        trader: trader.publicKey.toBase58(),
        marketPda,
        marketId,
        endTs: m.endTs.toNumber(),
        createSig,
        trades,
        explorer: `https://solscan.io/account/${marketPda}?cluster=devnet`,
      },
      null,
      2,
    ),
  );
  console.log(`\nstate saved to ${STATE_FILE}`);
  console.log("next: node dist/e2e-resolve.js");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
