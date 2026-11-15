// Wallet reads for PRD 4.4.5: one aggregate3 batch set at the head block (balanceOf + multiplier fields per token) and
// archive balances at block_i - 1, cached forever (a past balance never changes).
import type { Db } from "./db.js";
import { changesFor, tokenState } from "./db.js";
import { decodeAggregate3, encodeAggregate3 } from "./multicall.js";
import { tokenPosition, type TokenPosition } from "./position.js";
import { priceView } from "./prices.js";
import { HistoryUnavailableError, type QueuedReaders } from "./queue.js";
import { ethCall, headBlock, type Rpc } from "./rpc.js";
import type { EngineConfig, Hex } from "./types.js";

export const POSITION_SCHEMA = `
CREATE TABLE IF NOT EXISTS balance_archive (
  wallet TEXT NOT NULL,
  address TEXT NOT NULL,
  block TEXT NOT NULL,
  raw TEXT NOT NULL,
  PRIMARY KEY (wallet, address, block)
);
`;

const pad = (a: Hex) => a.toLowerCase().slice(2).padStart(64, "0");
const word = (r: { success: boolean; returnData: Hex } | undefined): bigint | null =>
  r && r.success && r.returnData.length >= 66 ? BigInt(r.returnData.slice(0, 66)) : null;

export interface WalletTokenState {
  token: Hex;
  raw: bigint;
  multiplier: bigint | null;
  newUIMultiplier: bigint | null;
  effectiveAt: bigint | null;
}

/** balanceOf(wallet), multiplier(), newUIMultiplier(), effectiveAt() for every token at `block`. */
export async function readWalletStates(rpc: Rpc, cfg: EngineConfig, wallet: Hex, tokens: Hex[], block: bigint): Promise<WalletTokenState[]> {
  const selectors = [`${cfg.balanceOfSelector}${pad(wallet)}` as Hex, cfg.multiplierSelector, cfg.newUIMultiplierSelector, cfg.effectiveAtSelector];
  const perBatch = Math.max(1, Math.floor(cfg.aggregate3MaxCalls / selectors.length));
  const out: WalletTokenState[] = [];
  for (let i = 0; i < tokens.length; i += perBatch) {
    const batch = tokens.slice(i, i + perBatch);
    const calls = batch.flatMap((target) => selectors.map((callData) => ({ target, allowFailure: true, callData })));
    const raw = await ethCall(rpc, cfg.multicall3, encodeAggregate3(calls), block);
    if (raw === null) throw new Error(`aggregate3 failed at block ${block}`);
    const r = decodeAggregate3(raw);
    batch.forEach((token, j) => {
      const m = word(r[j * 4 + 1]);
      out.push({
        token,
        raw: word(r[j * 4]) ?? 0n,
        multiplier: m === 0n ? null : m,
        newUIMultiplier: word(r[j * 4 + 2]),
        effectiveAt: word(r[j * 4 + 3]),
      });
    });
  }
  return out;
}

/** balanceOf(wallet) at `block`, from the cache or the archive host (then cached). */
export async function archivedBalance(db: Db, rpc: Rpc, cfg: EngineConfig, wallet: Hex, token: Hex, block: bigint): Promise<bigint> {
  const key = [wallet.toLowerCase(), token.toLowerCase(), block.toString()];
  const hit = db.prepare("SELECT raw FROM balance_archive WHERE wallet = ? AND address = ? AND block = ?").get(...key) as
    | { raw: string }
    | undefined;
  if (hit) return BigInt(hit.raw);
  const out = await ethCall(rpc, token, `${cfg.balanceOfSelector}${pad(wallet)}` as Hex, block);
  if (out === null) throw new HistoryUnavailableError(`balanceOf ${token} at ${block}: no answer`);
  const raw = BigInt(out.slice(0, 66));
  db.prepare("INSERT OR IGNORE INTO balance_archive VALUES (?, ?, ?, ?)").run(...key, raw.toString());
  return raw;
}

export interface WalletPosition {
  wallet: Hex;
  block: string;
  tokens: TokenPosition[];
  /** i18n key of the fixed sentence "Tokens deposited in other protocols are not counted." */
  noteKey: "position.notCounted";
}

/**
 * Position of `wallet` at the head block over every token with a stored history. Tokens with a zero balance are left
 * out (dividends are shown for tokens held now). An unavailable archive read marks that token, it does not fail all.
 * `cache` holds balance_archive; in production it is the API's own database, so the engine database stays single-writer.
 */
export async function walletPosition(
  db: Db,
  readers: QueuedReaders,
  cfg: EngineConfig,
  wallet: Hex,
  tokens: Hex[],
  nowS: number,
  cache: Db = db,
): Promise<WalletPosition> {
  const head = await headBlock(readers.head);
  const live = tokens.filter((t) => tokenState(db, t) !== null);
  const states = (await readWalletStates(readers.head, cfg, wallet, live, head)).filter((s) => s.raw > 0n && s.multiplier !== null);
  const out: TokenPosition[] = [];
  for (const s of states) {
    const changes = changesFor(db, s.token);
    const rawBefore = new Map<bigint, bigint>();
    for (const c of changes.filter((x) => x.kind === "distribution")) {
      try {
        rawBefore.set(c.block, await archivedBalance(cache, readers.archive, cfg, wallet, s.token, c.block - 1n));
      } catch (e) {
        if (!(e instanceof HistoryUnavailableError)) throw e;
      }
    }
    out.push(
      tokenPosition(
        { ...s, multiplier: s.multiplier as bigint, changes, rawBefore, price: priceView(db, s.token) },
        nowS,
      ),
    );
  }
  return { wallet: wallet.toLowerCase() as Hex, block: head.toString(), tokens: out, noteKey: "position.notCounted" };
}
