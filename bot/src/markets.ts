import { Keypair, PublicKey } from "@solana/web3.js";
import { config, requireMasterKey } from "./config";
import type { MarketRow, MarketStats, TradeWithUser, UserRow } from "./db";
import { Store } from "./db";
import {
  builderClient,
  clientFor,
  getSol,
  getTokenAmountRaw,
  getTokenBalance,
  loadBuilder,
  mintCollateral,
  sendSol,
  withBuilderLock,
} from "./solana";
import { decryptWallet, newCustodialWallet } from "./wallet";
import { marketState, minOutput, quoteSwap, type MarketState } from "./pm-amm-helpers";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface MarketView {
  row: MarketRow;
  state: MarketState;
  stats: MarketStats;
  lastTrade?: TradeWithUser;
}

export interface CreateMarketInput {
  chatId: string;
  creatorTelegramId: string;
  creatorUsername: string | null;
  creatorFirstName: string | null;
  question: string;
  rule: string;
  sourceUrl: string | null;
  durationSecs: number;
}

export interface BuyInput {
  marketRowId: number;
  telegramId: string;
  username: string | null;
  firstName: string | null;
  side: "yes" | "no";
  amountUsdc: number;
}

export interface BuyResult {
  row: MarketRow;
  sig: string;
  side: "yes" | "no";
  amountInMicro: number;
  amountOutMicro: number;
  feeMicro: number;
  priceAfter: number;
}

export interface ResolveResult {
  sig: string;
  side: "yes" | "no";
}

export interface SettleResult {
  winners: number;
  totalPaid: number;
  failures: number;
}

export interface PositionView {
  row: MarketRow;
  state: MarketState;
  yesQty: number;
  noQty: number;
  netInvested: number;
  value: number;
  pnl: number;
}

// One lock per user (wallet creation/funding) and per market (swap ordering).
const locks = new Map<string, Promise<unknown>>();
function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  locks.set(key, run);
  run.then(
    () => {
      if (locks.get(key) === run) locks.delete(key);
    },
    () => {
      if (locks.get(key) === run) locks.delete(key);
    },
  );
  return run;
}

function normalizeQuestion(question: string): string {
  return question.replace(/\s+/g, " ").trim();
}

function validateQuestion(question: string): string {
  const name = normalizeQuestion(question);
  const bytes = Buffer.byteLength(name, "utf8");
  if (bytes < 1) throw new Error("La pregunta está vacía.");
  if (bytes > 64) {
    throw new Error(
      `La pregunta ocupa ${bytes} bytes y el mercado on-chain admite 64. ` +
        "Acórtala (los acentos y signos cuentan como 2 bytes).",
    );
  }
  return name;
}

export class MarketService {
  constructor(
    private readonly store: Store,
    private readonly masterKey: Buffer = requireMasterKey(),
  ) {}

  async ensureUser(input: {
    telegramId: string;
    username: string | null;
    firstName: string | null;
  }): Promise<{ user: UserRow; keypair: Keypair }> {
    return withLock(`user:${input.telegramId}`, async () => {
      let user = this.store.getUserByTelegramId(input.telegramId);
      if (!user) {
        const { keypair, encrypted } = newCustodialWallet(input.telegramId, this.masterKey);
        user = this.store.insertUser({
          telegramId: input.telegramId,
          username: input.username,
          firstName: input.firstName,
          walletPubkey: keypair.publicKey.toBase58(),
          encSecret: encrypted.encSecret,
          iv: encrypted.iv,
          tag: encrypted.tag,
        });
      } else {
        this.store.touchUser(user.id, input.username, input.firstName);
      }

      if (!user.funded) {
        await this.fundUser(user);
        this.store.markUserFunded(user.id);
        user = this.store.getUserById(user.id) ?? user;
      }

      return { user, keypair: decryptWallet(user, this.masterKey) };
    });
  }

  private async fundUser(user: UserRow): Promise<void> {
    const pubkey = new PublicKey(user.wallet_pubkey);
    const [sol, collateral] = await Promise.all([
      getSol(pubkey),
      getTokenBalance(pubkey, config.collateralMint),
    ]);
    const builder = loadBuilder();
    if (sol < 0.005) {
      await sendSol(builder, pubkey, config.userFundSol);
    }
    if (collateral < 1) {
      await mintCollateral(pubkey, config.userFundUsdc);
    }
  }

  async balances(user: UserRow): Promise<{ sol: number; collateral: number }> {
    const pubkey = new PublicKey(user.wallet_pubkey);
    const [sol, collateral] = await Promise.all([
      getSol(pubkey),
      getTokenBalance(pubkey, config.collateralMint),
    ]);
    return { sol, collateral };
  }

  async createMarket(input: CreateMarketInput): Promise<{ row: MarketRow; signature: string }> {
    const question = validateQuestion(input.question);
    const rule = input.rule.replace(/\s+/g, " ").trim();
    if (rule.length < 5 || rule.length > 300 || /^(omitir|-)$/i.test(rule)) {
      throw new Error(
        "La regla de resolución es obligatoria y debe tener entre 5 y 300 caracteres.",
      );
    }
    if (input.durationSecs < 300) {
      throw new Error("La duración mínima del pm-AMM es 300 segundos.");
    }
    const creator = await this.ensureUser({
      telegramId: input.creatorTelegramId,
      username: input.creatorUsername,
      firstName: input.creatorFirstName,
    });

    const { marketId, marketPda, signature } = await withBuilderLock(() =>
      builderClient().send.createMarket({
        name: question,
        durationSecs: input.durationSecs,
        initialPriceBps: 5000,
        depositUsdc: config.seedUsdc,
      }),
    );

    const account = await builderClient().fetchMarket(new PublicKey(marketPda));
    if (!account) throw new Error("El mercado se creó pero no se pudo leer on-chain.");

    const row = this.store.createMarket({
      marketPda,
      marketId: String(marketId),
      chatId: input.chatId,
      creatorUserId: creator.user.id,
      question,
      rule,
      sourceUrl: input.sourceUrl,
      durationSecs: input.durationSecs,
      startTs: account.startTs.toNumber(),
      endTs: account.endTs.toNumber(),
      seedUsdc: config.seedUsdc,
    });
    return { row, signature };
  }

  async getView(row: MarketRow): Promise<MarketView> {
    const client = builderClient();
    const account = await client.fetchMarket(new PublicKey(row.market_pda));
    if (!account) throw new Error(`Mercado ${row.id} no encontrado on-chain.`);
    return {
      row,
      state: marketState(account),
      stats: this.store.marketStats(row.id),
      lastTrade: this.store.lastTrade(row.id),
    };
  }

  async listViews(chatId: string, openOnly = false): Promise<MarketView[]> {
    const rows = this.store.listMarketsByChat(chatId, openOnly);
    const views: MarketView[] = [];
    for (const row of rows) {
      try {
        views.push(await this.getView(row));
      } catch {
        // A stale DB row should not break /mercados.
      }
    }
    return views;
  }

  async buy(input: BuyInput): Promise<BuyResult> {
    const row = this.store.getMarketById(input.marketRowId);
    if (!row) throw new Error("Mercado no encontrado.");
    if (row.resolved) throw new Error("Este mercado ya está resuelto.");

    const { user, keypair } = await this.ensureUser({
      telegramId: input.telegramId,
      username: input.username,
      firstName: input.firstName,
    });

    return withLock(`market:${row.id}`, async () => {
      const client = clientFor(keypair);
      const market = new PublicKey(row.market_pda);
      const account = await client.fetchMarket(market);
      if (!account) throw new Error("Mercado no encontrado on-chain.");
      const state = marketState(account);
      if (state.resolved) throw new Error("Este mercado ya está resuelto.");
      if (state.expired) throw new Error("Este mercado ya cerró. Espera la resolución.");

      const amountUsdc = Math.round(input.amountUsdc * 100) / 100;
      if (amountUsdc < 0.1) throw new Error("El monto mínimo es 0,1 qUSDC.");
      if (amountUsdc > config.maxTradeUsdc) {
        throw new Error(`El monto máximo por trade es ${config.maxTradeUsdc} qUSDC.`);
      }
      const amountInMicro = Math.round(amountUsdc * 1_000_000);

      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const used = this.store.dailyUserVolume(user.id, since);
      if (used + amountInMicro > config.dailyUserLimitUsdc * 1_000_000) {
        throw new Error(
          `Llegaste al límite diario de ${config.dailyUserLimitUsdc} qUSDC. Intenta mañana.`,
        );
      }

      const balance = await getTokenBalance(keypair.publicKey, config.collateralMint);
      if (balance + 1e-6 < amountUsdc) {
        throw new Error(
          `Saldo insuficiente: tienes ${balance.toFixed(2)} qUSDC y quieres comprar ${amountUsdc.toFixed(2)}.`,
        );
      }

      const direction = input.side === "yes" ? "usdcToYes" : "usdcToNo";
      const quote = quoteSwap(account, direction, amountInMicro);
      const minOut = minOutput(quote, 150); // 1.5% de slippage

      const sideMint =
        input.side === "yes" ? client.yesMint(market) : client.noMint(market);
      const before = await getTokenAmountRaw(keypair.publicKey, sideMint);

      const sig = await client.send.swap(market, direction, amountInMicro, minOut);
      await sleep(900);

      const after = await getTokenAmountRaw(keypair.publicKey, sideMint);
      const actualOut = Number(after - before);
      const amountOutMicro = actualOut > 0 ? actualOut : quote.out;

      const updated = await client.fetchMarket(market);
      const priceAfter = updated ? marketState(updated).price : state.price;

      this.store.recordTrade({
        marketRowId: row.id,
        userId: user.id,
        side: input.side,
        direction,
        amountIn: amountInMicro,
        amountOut: amountOutMicro,
        fee: quote.fee,
        sig,
      });

      return {
        row,
        sig,
        side: input.side,
        amountInMicro,
        amountOutMicro,
        feeMicro: quote.fee,
        priceAfter,
      };
    });
  }

  async resolve(
    row: MarketRow,
    side: "yes" | "no",
    resolver: UserRow,
  ): Promise<ResolveResult> {
    if (row.creator_user_id !== resolver.id) {
      throw new Error("Solo el creador del mercado puede resolverlo.");
    }
    if (row.resolved) throw new Error("Este mercado ya está resuelto.");

    const market = new PublicKey(row.market_pda);
    const account = await builderClient().fetchMarket(market);
    if (!account) throw new Error("Mercado no encontrado on-chain.");
    if (account.resolved) {
      this.store.markResolved(row.id, account.winningSide);
      throw new Error("Este mercado ya fue resuelto on-chain.");
    }
    if (account.endTs.toNumber() > Math.floor(Date.now() / 1000)) {
      throw new Error("El mercado todavía no cerró.");
    }

    const sig = await withBuilderLock(() => builderClient().send.resolveMarket(market, side));
    this.store.markResolved(row.id, side === "yes" ? 1 : 2);
    return { sig, side };
  }

  async settleWinners(row: MarketRow, side: "yes" | "no"): Promise<SettleResult> {
    const market = new PublicKey(row.market_pda);
    const traders = this.store.marketTraders(row.id);
    const builder = loadBuilder();
    let winners = 0;
    let totalPaid = 0;
    let failures = 0;

    for (const user of traders) {
      try {
        const keypair = decryptWallet(user, this.masterKey);
        const client = clientFor(keypair);
        const mint = side === "yes" ? client.yesMint(market) : client.noMint(market);
        const amount = await getTokenAmountRaw(keypair.publicKey, mint);
        if (amount <= 0n) continue;

        const sol = await getSol(keypair.publicKey);
        if (sol < 0.003) {
          await sendSol(builder, keypair.publicKey, 0.005);
        }

        const sig = await client.send.claimWinnings(market);
        this.store.recordClaim({
          marketRowId: row.id,
          userId: user.id,
          amount: Number(amount),
          sig,
        });
        winners += 1;
        totalPaid += Number(amount) / 1e6;
      } catch (error) {
        failures += 1;
        console.error(
          `claim failed for user ${user.id} on market ${row.id}:`,
          error instanceof Error ? error.message : error,
        );
      }
    }

    return { winners, totalPaid, failures };
  }

  async positions(user: UserRow, chatId: string): Promise<PositionView[]> {
    const trades = this.store.userTradesInChat(user.id, chatId);
    const claims = this.store.claimsForUserInChat(user.id, chatId);
    const byMarket = new Map<number, typeof trades>();
    for (const trade of trades) {
      const list = byMarket.get(trade.market_row_id) ?? [];
      list.push(trade);
      byMarket.set(trade.market_row_id, list);
    }

    const client = builderClient();
    const out: PositionView[] = [];
    for (const [marketRowId, marketTrades] of byMarket) {
      const row = this.store.getMarketById(marketRowId);
      if (!row) continue;
      const market = new PublicKey(row.market_pda);
      const account = await client.fetchMarket(market);
      if (!account) continue;
      const state = marketState(account);
      const pubkey = new PublicKey(user.wallet_pubkey);
      const [yesRaw, noRaw] = await Promise.all([
        getTokenAmountRaw(pubkey, client.yesMint(market)),
        getTokenAmountRaw(pubkey, client.noMint(market)),
      ]);

      const buys = marketTrades
        .filter((t) => t.direction === "usdcToYes" || t.direction === "usdcToNo")
        .reduce((a, t) => a + t.amount_in, 0);
      const sells = marketTrades
        .filter((t) => t.direction === "yesToUsdc" || t.direction === "noToUsdc")
        .reduce((a, t) => a + t.amount_out, 0);
      const claimed = claims
        .filter((c) => c.market_row_id === marketRowId)
        .reduce((a, c) => a + c.amount, 0);

      const valueMicro = state.resolved
        ? state.winner === "yes"
          ? Number(yesRaw)
          : state.winner === "no"
            ? Number(noRaw)
            : 0
        : Math.round(Number(yesRaw) * state.price + Number(noRaw) * (1 - state.price));

      out.push({
        row,
        state,
        yesQty: Number(yesRaw) / 1e6,
        noQty: Number(noRaw) / 1e6,
        netInvested: (buys - sells) / 1e6,
        value: valueMicro / 1e6,
        pnl: (valueMicro + sells + claimed - buys) / 1e6,
      });
    }
    return out.sort((a, b) => b.row.id - a.row.id);
  }

  leaderboard(chatId: string): ReturnType<Store["leaderboard"]> {
    return this.store.leaderboard(chatId);
  }
}
