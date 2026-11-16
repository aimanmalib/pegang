// Canonical notice document (PRD 4.6.2): sorted keys, no whitespace, every value a string or null. The bytes served at
// /n/<id>.json are exactly the bytes hashed, so anyone can recompute dataHash = keccak256(bytes).
import { keccak256, stringToHex } from "viem";
import type { Hex } from "../engine/types.js";
import type { NoticeEvent } from "./detect.js";

export const NOTICE_VERSION = "1";

/** JSON with keys sorted at every level and no insignificant whitespace. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export interface NoticeDoc {
  body: string;
  dataHash: Hex;
}

/** Document for one event. Token address lower-case; numbers as decimal strings. */
export function noticeDoc(e: NoticeEvent): NoticeDoc {
  const body = canonicalJson({
    version: NOTICE_VERSION,
    kind: String(e.kind),
    token: e.token.toLowerCase(),
    symbol: e.symbol,
    ref: e.ref,
    before: e.before,
    after: e.after,
    block: e.block,
    timestamp: String(e.timestamp),
    effectiveAt: e.effectiveAt,
    source: e.source,
  });
  return { body, dataHash: keccak256(stringToHex(body)) };
}
