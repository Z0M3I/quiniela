import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";
import { Keypair } from "@solana/web3.js";
import type { UserRow } from "./db";

const AAD_PREFIX = "quiniela:user:";

function aad(telegramId: string): Buffer {
  return Buffer.from(`${AAD_PREFIX}${telegramId}`, "utf8");
}

export interface EncryptedSecret {
  encSecret: string;
  iv: string;
  tag: string;
}

export function encryptWallet(secretKey: Uint8Array, telegramId: string, masterKey: Buffer): EncryptedSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", masterKey, iv);
  cipher.setAAD(aad(telegramId));
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(secretKey)), cipher.final()]);
  return {
    encSecret: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}

export function decryptWallet(user: UserRow, masterKey: Buffer): Keypair {
  const iv = Buffer.from(user.iv, "base64");
  const tag = Buffer.from(user.tag, "base64");
  const decipher = createDecipheriv("aes-256-gcm", masterKey, iv);
  decipher.setAAD(aad(user.telegram_id));
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([
    decipher.update(Buffer.from(user.enc_secret, "base64")),
    decipher.final(),
  ]);
  return Keypair.fromSecretKey(Uint8Array.from(plain));
}

export function newCustodialWallet(telegramId: string, masterKey: Buffer): {
  keypair: Keypair;
  encrypted: EncryptedSecret;
} {
  const keypair = Keypair.generate();
  return {
    keypair,
    encrypted: encryptWallet(keypair.secretKey, telegramId, masterKey),
  };
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}
