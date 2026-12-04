import fs from "fs";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
  getMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  transfer,
} from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import { config } from "./config";

let cachedConnection: Connection | null = null;
let cachedBuilder: Keypair | null = null;
let cachedBuilderClient: PmAmmClient | null = null;

// All transactions signed by the builder wallet go through this queue. It
// prevents two market creations / mints from racing on the same payer.
let builderQueue: Promise<unknown> = Promise.resolve();

export function withBuilderLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = builderQueue.then(fn, fn);
  builderQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export function connection(): Connection {
  if (!cachedConnection) {
    cachedConnection = new Connection(config.rpcUrl, "confirmed");
  }
  return cachedConnection;
}

export function loadBuilder(): Keypair {
  if (cachedBuilder) return cachedBuilder;
  const file = config.builderWalletPath;
  if (!fs.existsSync(file)) {
    throw new Error(
      `Builder wallet not found at ${file}. Run the Day 1 spike first or set BUILDER_WALLET_PATH.`,
    );
  }
  const secret = JSON.parse(fs.readFileSync(file, "utf8")) as number[];
  cachedBuilder = Keypair.fromSecretKey(Uint8Array.from(secret));
  return cachedBuilder;
}

export function builderClient(): PmAmmClient {
  if (cachedBuilderClient) return cachedBuilderClient;
  const provider = new AnchorProvider(connection(), new Wallet(loadBuilder()), {
    commitment: "confirmed",
  });
  cachedBuilderClient = PmAmmClient.fromProvider(
    provider,
    config.programId,
    config.collateralMint,
  );
  return cachedBuilderClient;
}

export function clientFor(keypair: Keypair): PmAmmClient {
  const provider = new AnchorProvider(connection(), new Wallet(keypair), {
    commitment: "confirmed",
  });
  return PmAmmClient.fromProvider(provider, config.programId, config.collateralMint);
}

export async function getSol(pubkey: PublicKey): Promise<number> {
  return (await connection().getBalance(pubkey)) / LAMPORTS_PER_SOL;
}

export async function getTokenBalance(owner: PublicKey, mint: PublicKey): Promise<number> {
  const ata = getAssociatedTokenAddressSync(mint, owner);
  try {
    const balance = await connection().getTokenAccountBalance(ata);
    return balance.value.uiAmount ?? 0;
  } catch {
    return 0;
  }
}

/** Exact raw token amount (6 decimals for qUSDC), as bigint. */
export async function getTokenAmountRaw(owner: PublicKey, mint: PublicKey): Promise<bigint> {
  const ata = getAssociatedTokenAddressSync(mint, owner);
  try {
    const balance = await connection().getTokenAccountBalance(ata);
    return BigInt(balance.value.amount);
  } catch {
    return 0n;
  }
}

export async function ensureAta(
  owner: PublicKey,
  mint: PublicKey,
  payer: Keypair,
  allowOwnerOffCurve = false,
): Promise<PublicKey> {
  return withBuilderLock(async () => {
    const ata = getAssociatedTokenAddressSync(mint, owner, allowOwnerOffCurve);
    const info = await connection().getAccountInfo(ata);
    if (info) return ata;
    const tx = new Transaction().add(
      createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, ata, owner, mint),
    );
    await sendAndConfirmTransaction(connection(), tx, [payer], { commitment: "confirmed" });
    return ata;
  });
}

export async function sendSol(from: Keypair, to: PublicKey, amountSol: number): Promise<string> {
  return withBuilderLock(async () => {
    const tx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: from.publicKey,
        toPubkey: to,
        lamports: Math.round(amountSol * LAMPORTS_PER_SOL),
      }),
    );
    return sendAndConfirmTransaction(connection(), tx, [from], { commitment: "confirmed" });
  });
}

export async function mintCollateral(to: PublicKey, amount: number): Promise<string> {
  return withBuilderLock(async () => {
    const builder = loadBuilder();
    const mintInfo = await getMint(connection(), config.collateralMint);
    if (!mintInfo.mintAuthority || !mintInfo.mintAuthority.equals(builder.publicKey)) {
      throw new Error(
        `The builder wallet is not the mint authority for ${config.collateralMint.toBase58()}. ` +
          "Use the qUSDC mint created by the Day 1 spike or switch COLLATERAL_MINT.",
      );
    }
    const ata = await getOrCreateAssociatedTokenAccount(
      connection(),
      builder,
      config.collateralMint,
      to,
    );
    const sig = await mintTo(
      connection(),
      builder,
      config.collateralMint,
      ata.address,
      builder,
      Math.round(amount * 1_000_000),
    );
    await connection().confirmTransaction(sig, "confirmed");
    return sig;
  });
}

export async function transferCollateral(
  from: Keypair,
  to: PublicKey,
  amount: number,
): Promise<string> {
  const fromAta = await ensureAta(from.publicKey, config.collateralMint, from);
  const toAta = await ensureAta(to, config.collateralMint, from);
  const sig = await transfer(
    connection(),
    from,
    fromAta,
    toAta,
    from.publicKey,
    Math.round(amount * 1_000_000),
  );
  await connection().confirmTransaction(sig, "confirmed");
  return sig;
}

export interface BuilderStatus {
  pubkey: string;
  sol: number;
  collateral: number;
  isMintAuthority: boolean;
}

export async function builderStatus(): Promise<BuilderStatus> {
  const builder = loadBuilder();
  const [sol, collateral, mintInfo] = await Promise.all([
    getSol(builder.publicKey),
    getTokenBalance(builder.publicKey, config.collateralMint),
    getMint(connection(), config.collateralMint),
  ]);
  return {
    pubkey: builder.publicKey.toBase58(),
    sol,
    collateral,
    isMintAuthority: Boolean(mintInfo.mintAuthority?.equals(builder.publicKey)),
  };
}

export async function assertBuilderReady(): Promise<BuilderStatus> {
  const status = await builderStatus();
  if (status.sol < 0.05) {
    throw new Error(
      `Builder wallet ${status.pubkey} has ${status.sol.toFixed(4)} SOL. Fund it with devnet SOL.`,
    );
  }
  if (status.collateral < config.seedUsdc + config.userFundUsdc) {
    throw new Error(
      `Builder wallet has ${status.collateral.toFixed(2)} qUSDC, need at least ` +
        `${(config.seedUsdc + config.userFundUsdc).toFixed(2)}. Mint more or lower SEED_USDC/USER_FUND_USDC.`,
    );
  }
  if (!status.isMintAuthority) {
    throw new Error(
      `Builder is not the mint authority for ${config.collateralMint.toBase58()}. ` +
        "New users cannot be funded. Use the qUSDC mint or configure a faucet fallback.",
    );
  }
  return status;
}
