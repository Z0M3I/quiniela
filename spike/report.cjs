/**
 * Read-only report for the Day 1 spike. No transactions are sent.
 *
 *   node report.cjs
 *
 * Prints every signature with its block time, slot, fee and error status,
 * plus the final market state and balances.
 */
const fs = require("fs");
const path = require("path");
const { Connection, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");

const RPC = process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey(
  process.env.PROGRAM_ID || "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y",
);
const STATE = path.join(__dirname, ".state.json");

const conn = new Connection(RPC, "confirmed");
const state = JSON.parse(fs.readFileSync(STATE, "utf8"));
const market = new PublicKey(state.marketPda);
const mint = new PublicKey(state.collateralMint);
const builder = new PublicKey(state.creator);
const trader = new PublicKey(state.trader);

const solscan = (sig) => `https://solscan.io/tx/${sig}?cluster=devnet`;

async function txRow(label, sig) {
  const tx = await conn.getTransaction(sig, {
    maxSupportedTransactionVersion: 0,
    commitment: "confirmed",
  });
  if (!tx) return { label, sig, missing: true };
  const when = tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : "?";
  const cu = tx.meta?.computeUnitsConsumed ?? "?";
  return {
    label,
    sig,
    when,
    slot: tx.slot,
    feeSol: (tx.meta?.fee ?? 0) / LAMPORTS_PER_SOL,
    cu,
    err: tx.meta?.err ? JSON.stringify(tx.meta.err) : "ok",
  };
}

async function balance(owner, tokenMint = mint) {
  const ata = getAssociatedTokenAddressSync(tokenMint, owner);
  try {
    return (await conn.getTokenAccountBalance(ata)).value.uiAmountString;
  } catch {
    return "0 (cuenta cerrada o inexistente)";
  }
}

async function main() {
  const client = PmAmmClient.readOnly(conn, PROGRAM_ID, mint);
  const m = await client.fetchMarket(market);
  if (!m) throw new Error("market not found");

  const rows = [];
  rows.push(await txRow("create", state.createSig));
  for (const t of state.trades) rows.push(await txRow(t.label, t.sig));
  rows.push(await txRow("resolve", state.resolveSig));
  rows.push(await txRow("claim", state.claimSig));
  rows.push(await txRow("LP residual", state.lpSig));

  console.log("SIGNATURES");
  for (const r of rows) {
    if (r.missing) {
      console.log(`${r.label.padEnd(12)} ${r.sig}  (not found)`);
      continue;
    }
    console.log(
      `${r.label.padEnd(12)} ${r.when}  slot ${r.slot}  fee ${r.feeSol.toFixed(6)} SOL  ` +
        `CU ${r.cu}  ${r.err}\n             ${solscan(r.sig)}`,
    );
  }

  const start = m.startTs.toNumber();
  const end = m.endTs.toNumber();
  console.log("\nMARKET");
  console.log(`pda       ${market.toBase58()}`);
  console.log(`mint      ${mint.toBase58()}`);
  console.log(`name      ${Buffer.from(m.name).toString("utf8").replace(/\0+$/, "")}`);
  console.log(`start     ${new Date(start * 1000).toISOString()}`);
  console.log(`end       ${new Date(end * 1000).toISOString()}`);
  console.log(`resolved  ${m.resolved}  winningSide=${m.winningSide}`);
  console.log(`explorer  https://solscan.io/account/${market.toBase58()}?cluster=devnet`);

  const usdcVolume = state.trades
    .filter((t) => t.direction === "usdcToYes" || t.direction === "usdcToNo")
    .reduce((a, t) => a + t.amountIn, 0);
  const sellOut = state.trades
    .filter((t) => t.direction === "yesToUsdc" || t.direction === "noToUsdc")
    .reduce((a, t) => a + t.quoteOut, 0);
  const fees = state.trades.reduce((a, t) => a + t.fee, 0);
  console.log("\nTRACTION (this spike)");
  console.log(`trades          ${state.trades.length}`);
  console.log(`buy volume      ${(usdcVolume / 1e6).toFixed(6)} qUSDC`);
  console.log(`sell proceeds   ${(sellOut / 1e6).toFixed(6)} qUSDC`);
  console.log(`fees             ${(fees / 1e6).toFixed(6)} qUSDC (2% USDC leg)`);
  console.log(`creator half     ${(fees / 2 / 1e6).toFixed(6)} qUSDC`);
  console.log(`DAO half         ${(fees / 2 / 1e6).toFixed(6)} qUSDC`);

  console.log("\nBALANCES");
  console.log(`builder SOL      ${((await conn.getBalance(builder)) / LAMPORTS_PER_SOL).toFixed(6)}`);
  console.log(`trader SOL       ${((await conn.getBalance(trader)) / LAMPORTS_PER_SOL).toFixed(6)}`);
  console.log(`builder qUSDC    ${await balance(builder)}`);
  console.log(`trader qUSDC     ${await balance(trader)}`);
  console.log(`trader YES       ${await balance(trader, client.yesMint(market))}`);
  console.log(`trader NO        ${await balance(trader, client.noMint(market))}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
