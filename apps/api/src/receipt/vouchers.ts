// Receipt vouchers for one signed-in wallet (PRD 4.3.2, 4.7): every "distribution" multiplier change on a token in the
// wallet's Holder Pass where the wallet held a balance at block_i - 1 (raw_i > 0), signed by the attester with a deadline
// of limits.json receipt.deadline_s. Ratio changes are never receipts. Collected receipts are reported, not signed again.
import { changesFor, type Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import { shareDeltaE18, type ReceiptDomain, type ReceiptSigner } from "./voucher.js";

export interface ReceiptLimits {
  deadline_s: number;
  per_ip_per_minute: number;
  max_receipts: number;
}

export interface ReceiptDeps {
  /** Tokens in the wallet's pass; null = no pass. */
  clubs: (address: Hex) => Promise<Hex[] | null>;
  /** Archive balanceOf(wallet) at a past block. */
  balanceAt: (wallet: Hex, token: Hex, block: bigint) => Promise<bigint>;
  /** PegangPass.collected(holder, token, updateBlock) at the head. */
  collected: (holder: Hex, token: Hex, updateBlock: bigint) => Promise<boolean>;
  symbol: (token: Hex) => string;
  sign: ReceiptSigner;
  domain: ReceiptDomain;
}

export interface Voucher {
  token: Hex;
  symbol: string;
  updateBlock: string;
  timestamp: number;
  before: string;
  after: string;
  /** raw_i: balanceOf at updateBlock - 1. */
  raw: string;
  shareDeltaE18: string;
  collected: boolean;
  /** Absent once collected. */
  deadline?: string;
  signature?: Hex;
}

/** `{ pass: false }` without a pass; otherwise the newest `max_receipts` distributions held, newest first. */
export async function vouchersFor(
  db: Db,
  d: ReceiptDeps,
  l: ReceiptLimits,
  address: Hex,
  nowS: number,
  only?: Hex,
): Promise<{ pass: boolean; receipts: Voucher[] }> {
  const clubs = await d.clubs(address);
  if (clubs === null) return { pass: false, receipts: [] };
  const tokens = clubs.map((t) => t.toLowerCase() as Hex).filter((t) => !only || t === only.toLowerCase());
  const changes = tokens
    .flatMap((t) => changesFor(db, t))
    .filter((c) => c.kind === "distribution" && c.block > 0n)
    .sort((a, b) => b.timestamp - a.timestamp || Number(b.block - a.block));
  const deadline = BigInt(nowS + l.deadline_s);
  const out: Voucher[] = [];
  for (const c of changes) {
    if (out.length >= l.max_receipts) break;
    const token = c.token.toLowerCase() as Hex;
    const raw = await d.balanceAt(address, token, c.block - 1n);
    if (raw === 0n) continue;
    const delta = shareDeltaE18(raw, c.before, c.after);
    const base = {
      token,
      symbol: d.symbol(token),
      updateBlock: c.block.toString(),
      timestamp: c.timestamp,
      before: c.before.toString(),
      after: c.after.toString(),
      raw: raw.toString(),
      shareDeltaE18: delta.toString(),
    };
    if (await d.collected(address, token, c.block)) {
      out.push({ ...base, collected: true });
      continue;
    }
    const message = { holder: address, token, updateBlock: c.block, shareDeltaE18: delta, deadline };
    out.push({ ...base, collected: false, deadline: deadline.toString(), signature: await d.sign(d.domain, message) });
  }
  return { pass: true, receipts: out };
}
