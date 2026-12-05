import fs from "fs";
import path from "path";
import { DatabaseSync } from "node:sqlite";

export interface UserRow {
  id: number;
  telegram_id: string;
  username: string | null;
  first_name: string | null;
  wallet_pubkey: string;
  enc_secret: string;
  iv: string;
  tag: string;
  funded: number;
  created_at: string;
}

export interface MarketRow {
  id: number;
  market_pda: string;
  market_id: string;
  chat_id: string;
  creator_user_id: number;
  question: string;
  rule: string;
  source_url: string | null;
  duration_secs: number;
  start_ts: number;
  end_ts: number;
  seed_usdc: number;
  card_message_id: number | null;
  resolved: number;
  winning_side: number | null;
  created_at: string;
}

export interface TradeRow {
  id: number;
  market_row_id: number;
  user_id: number;
  side: "yes" | "no";
  direction: string;
  amount_in: number;
  amount_out: number;
  fee: number;
  sig: string;
  created_at: string;
}

export interface ClaimRow {
  id: number;
  market_row_id: number;
  user_id: number;
  amount: number;
  sig: string;
  created_at: string;
}

export interface MarketStats {
  trades: number;
  buyVolume: number;
  fees: number;
}

export interface TradeWithUser extends TradeRow {
  username: string | null;
  first_name: string | null;
}

export class Store {
  readonly db: DatabaseSync;

  constructor(dbPath: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA foreign_keys = ON");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_id TEXT NOT NULL UNIQUE,
        username TEXT,
        first_name TEXT,
        wallet_pubkey TEXT NOT NULL,
        enc_secret TEXT NOT NULL,
        iv TEXT NOT NULL,
        tag TEXT NOT NULL,
        funded INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS markets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        market_pda TEXT NOT NULL UNIQUE,
        market_id TEXT NOT NULL,
        chat_id TEXT NOT NULL,
        creator_user_id INTEGER NOT NULL,
        question TEXT NOT NULL,
        rule TEXT NOT NULL,
        source_url TEXT,
        duration_secs INTEGER NOT NULL,
        start_ts INTEGER NOT NULL,
        end_ts INTEGER NOT NULL,
        seed_usdc REAL NOT NULL,
        card_message_id INTEGER,
        resolved INTEGER NOT NULL DEFAULT 0,
        winning_side INTEGER,
        created_at TEXT NOT NULL,
        FOREIGN KEY (creator_user_id) REFERENCES users(id)
      );

      CREATE TABLE IF NOT EXISTS trades (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        market_row_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        side TEXT NOT NULL,
        direction TEXT NOT NULL,
        amount_in INTEGER NOT NULL,
        amount_out INTEGER NOT NULL,
        fee INTEGER NOT NULL,
        sig TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (market_row_id) REFERENCES markets(id),
        FOREIGN KEY (user_id) REFERENCES users(id)
      );

      CREATE TABLE IF NOT EXISTS claims (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        market_row_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        amount INTEGER NOT NULL,
        sig TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (market_row_id) REFERENCES markets(id),
        FOREIGN KEY (user_id) REFERENCES users(id)
      );

      CREATE INDEX IF NOT EXISTS idx_markets_chat ON markets(chat_id);
      CREATE INDEX IF NOT EXISTS idx_trades_market ON trades(market_row_id);
      CREATE INDEX IF NOT EXISTS idx_trades_user ON trades(user_id);
      CREATE INDEX IF NOT EXISTS idx_claims_market ON claims(market_row_id);
    `);
    // Lightweight migration for databases created before `funded` existed.
    try {
      this.db.exec("ALTER TABLE users ADD COLUMN funded INTEGER NOT NULL DEFAULT 0");
    } catch {
      // column already exists
    }
  }

  close(): void {
    this.db.close();
  }

  // ---- users -------------------------------------------------------------

  getUserByTelegramId(telegramId: string): UserRow | undefined {
    return this.db
      .prepare("SELECT * FROM users WHERE telegram_id = ?")
      .get(telegramId) as UserRow | undefined;
  }

  getUserById(id: number): UserRow | undefined {
    return this.db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined;
  }

  insertUser(input: {
    telegramId: string;
    username: string | null;
    firstName: string | null;
    walletPubkey: string;
    encSecret: string;
    iv: string;
    tag: string;
  }): UserRow {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO users (telegram_id, username, first_name, wallet_pubkey, enc_secret, iv, tag, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.telegramId,
        input.username,
        input.firstName,
        input.walletPubkey,
        input.encSecret,
        input.iv,
        input.tag,
        now,
      );
    const user = this.getUserByTelegramId(input.telegramId);
    if (!user) throw new Error("user insert failed");
    return user;
  }

  touchUser(userId: number, username: string | null, firstName: string | null): void {
    this.db
      .prepare("UPDATE users SET username = ?, first_name = ? WHERE id = ?")
      .run(username, firstName, userId);
  }

  markUserFunded(userId: number): void {
    this.db.prepare("UPDATE users SET funded = 1 WHERE id = ?").run(userId);
  }

  // ---- markets -----------------------------------------------------------

  createMarket(input: {
    marketPda: string;
    marketId: string;
    chatId: string;
    creatorUserId: number;
    question: string;
    rule: string;
    sourceUrl: string | null;
    durationSecs: number;
    startTs: number;
    endTs: number;
    seedUsdc: number;
  }): MarketRow {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO markets
         (market_pda, market_id, chat_id, creator_user_id, question, rule, source_url,
          duration_secs, start_ts, end_ts, seed_usdc, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.marketPda,
        input.marketId,
        input.chatId,
        input.creatorUserId,
        input.question,
        input.rule,
        input.sourceUrl,
        input.durationSecs,
        input.startTs,
        input.endTs,
        input.seedUsdc,
        now,
      );
    const row = this.db
      .prepare("SELECT * FROM markets WHERE market_pda = ?")
      .get(input.marketPda) as MarketRow | undefined;
    if (!row) throw new Error("market insert failed");
    return row;
  }

  getMarketById(id: number): MarketRow | undefined {
    return this.db.prepare("SELECT * FROM markets WHERE id = ?").get(id) as
      | MarketRow
      | undefined;
  }

  getMarketByPda(pda: string): MarketRow | undefined {
    return this.db.prepare("SELECT * FROM markets WHERE market_pda = ?").get(pda) as
      | MarketRow
      | undefined;
  }

  listMarketsByChat(chatId: string, openOnly = false): MarketRow[] {
    const sql = openOnly
      ? "SELECT * FROM markets WHERE chat_id = ? AND resolved = 0 ORDER BY id DESC"
      : "SELECT * FROM markets WHERE chat_id = ? ORDER BY id DESC";
    return this.db.prepare(sql).all(chatId) as unknown as MarketRow[];
  }

  setCardMessage(marketRowId: number, messageId: number): void {
    this.db
      .prepare("UPDATE markets SET card_message_id = ? WHERE id = ?")
      .run(messageId, marketRowId);
  }

  markResolved(marketRowId: number, winningSide: number): void {
    this.db
      .prepare("UPDATE markets SET resolved = 1, winning_side = ? WHERE id = ?")
      .run(winningSide, marketRowId);
  }

  // ---- trades ------------------------------------------------------------

  recordTrade(input: {
    marketRowId: number;
    userId: number;
    side: "yes" | "no";
    direction: string;
    amountIn: number;
    amountOut: number;
    fee: number;
    sig: string;
  }): TradeRow {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO trades
         (market_row_id, user_id, side, direction, amount_in, amount_out, fee, sig, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.marketRowId,
        input.userId,
        input.side,
        input.direction,
        input.amountIn,
        input.amountOut,
        input.fee,
        input.sig,
        now,
      );
    const row = this.db
      .prepare("SELECT * FROM trades WHERE sig = ? ORDER BY id DESC LIMIT 1")
      .get(input.sig) as TradeRow | undefined;
    if (!row) throw new Error("trade insert failed");
    return row;
  }

  marketStats(marketRowId: number): MarketStats {
    const row = this.db
      .prepare(
        `SELECT
           COUNT(*) AS trades,
           COALESCE(SUM(CASE WHEN direction IN ('usdcToYes','usdcToNo') THEN amount_in ELSE 0 END), 0) AS buyVolume,
           COALESCE(SUM(fee), 0) AS fees
         FROM trades WHERE market_row_id = ?`,
      )
      .get(marketRowId) as { trades: number; buyVolume: number; fees: number };
    return {
      trades: Number(row.trades),
      buyVolume: Number(row.buyVolume),
      fees: Number(row.fees),
    };
  }

  lastTrade(marketRowId: number): TradeWithUser | undefined {
    return this.db
      .prepare(
        `SELECT t.*, u.username, u.first_name
         FROM trades t JOIN users u ON u.id = t.user_id
         WHERE t.market_row_id = ? ORDER BY t.id DESC LIMIT 1`,
      )
      .get(marketRowId) as TradeWithUser | undefined;
  }

  userTradesInChat(userId: number, chatId: string): Array<TradeRow & { question: string }> {
    return this.db
      .prepare(
        `SELECT t.*, m.question
         FROM trades t JOIN markets m ON m.id = t.market_row_id
         WHERE t.user_id = ? AND m.chat_id = ? ORDER BY t.id DESC`,
      )
      .all(userId, chatId) as unknown as Array<TradeRow & { question: string }>;
  }

  marketTraders(marketRowId: number): UserRow[] {
    return this.db
      .prepare(
        `SELECT DISTINCT u.*
         FROM users u JOIN trades t ON t.user_id = u.id
         WHERE t.market_row_id = ?`,
      )
      .all(marketRowId) as unknown as UserRow[];
  }

  usersInChat(chatId: string): UserRow[] {
    return this.db
      .prepare(
        `SELECT DISTINCT u.*
         FROM users u
         JOIN trades t ON t.user_id = u.id
         JOIN markets m ON m.id = t.market_row_id
         WHERE m.chat_id = ?`,
      )
      .all(chatId) as unknown as UserRow[];
  }

  leaderboard(chatId: string): Array<{
    userId: number;
    username: string | null;
    firstName: string | null;
    trades: number;
    volume: number;
    fees: number;
  }> {
    const rows = this.db
      .prepare(
        `SELECT
           u.id AS userId,
           u.username AS username,
           u.first_name AS firstName,
           COUNT(t.id) AS trades,
           COALESCE(SUM(CASE WHEN t.direction IN ('usdcToYes','usdcToNo') THEN t.amount_in ELSE 0 END), 0) AS volume,
           COALESCE(SUM(t.fee), 0) AS fees
         FROM trades t
         JOIN users u ON u.id = t.user_id
         JOIN markets m ON m.id = t.market_row_id
         WHERE m.chat_id = ?
         GROUP BY u.id
         ORDER BY volume DESC`,
      )
      .all(chatId) as Array<{
      userId: number;
      username: string | null;
      firstName: string | null;
      trades: number;
      volume: number;
      fees: number;
    }>;
    return rows.map((r) => ({
      ...r,
      trades: Number(r.trades),
      volume: Number(r.volume),
      fees: Number(r.fees),
    }));
  }

  dailyUserVolume(userId: number, sinceIso: string): number {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(amount_in), 0) AS total
         FROM trades
         WHERE user_id = ? AND created_at >= ? AND direction IN ('usdcToYes','usdcToNo')`,
      )
      .get(userId, sinceIso) as { total: number };
    return Number(row.total);
  }

  // ---- claims ------------------------------------------------------------

  recordClaim(input: {
    marketRowId: number;
    userId: number;
    amount: number;
    sig: string;
  }): void {
    this.db
      .prepare(
        `INSERT INTO claims (market_row_id, user_id, amount, sig, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(input.marketRowId, input.userId, input.amount, input.sig, new Date().toISOString());
  }

  claimsForUserInChat(userId: number, chatId: string): ClaimRow[] {
    return this.db
      .prepare(
        `SELECT c.* FROM claims c JOIN markets m ON m.id = c.market_row_id
         WHERE c.user_id = ? AND m.chat_id = ?`,
      )
      .all(userId, chatId) as unknown as ClaimRow[];
  }
}
