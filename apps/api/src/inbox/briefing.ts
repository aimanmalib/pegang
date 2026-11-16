// Personal briefings (PRD 4.6.3): for a Holder Pass holder, one entry per notice of kinds 2-5 on a token in their pass,
// when they held that token at the notice block, with their own numbers. The web app turns the fields into text from
// the language files; nothing here is advice, only the arithmetic of balance x multiplier.
import type { Db } from "../engine/db.js";
import { formatScaled, RAW_SCALE, UNIT_SCALE } from "../engine/position.js";
import type { Hex } from "../engine/types.js";

export interface BriefingLimits {
  kinds: number[];
  lookback_days: number;
  max_briefings: number;
  units_dp: number;
}

export interface Briefing {
  notice: number;
  kind: number;
  token: Hex;
  symbol: string;
  block: string | null;
  timestamp: number;
  tokens: string;
  /** Share-equivalent units with the multiplier before and after the notice (null when the notice has no such value). */
  unitsBefore: string | null;
  unitsAfter: string | null;
  before: string | null;
  after: string | null;
  effectiveAt: string | null;
}

export interface BriefingDeps {
  /** Pass holder's clubs; null = no pass. */
  clubs: (address: Hex) => Promise<Hex[] | null>;
  /** balanceOf at a block; null block = the current head. */
  balanceAt: (wallet: Hex, token: Hex, block: bigint | null) => Promise<bigint>;
}

interface NoticeBody {
  kind: string;
  token: string;
  symbol: string;
  before: string | null;
  after: string | null;
  block: string | null;
  timestamp: string;
  effectiveAt?: string | null;
}

/** Notices of the given kinds on the given tokens since `sinceS`, newest first. Empty when the agent has not run yet. */
export function noticesFor(db: Db, tokens: Hex[], kinds: number[], sinceS: number, limit: number): Array<{ id: number; body: NoticeBody }> {
  const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'notices'").get();
  if (!has || tokens.length === 0 || kinds.length === 0) return [];
  const q = (n: number) => Array(n).fill("?").join(",");
  const rows = db
    .prepare(`SELECT id, body FROM notices WHERE token IN (${q(tokens.length)}) AND kind IN (${q(kinds.length)}) ORDER BY id DESC`)
    .all(...tokens.map((t) => t.toLowerCase()), ...kinds) as Array<{ id: number; body: string }>;
  const out: Array<{ id: number; body: NoticeBody }> = [];
  for (const r of rows) {
    const body = JSON.parse(r.body) as NoticeBody;
    if (Number(body.timestamp) < sinceS) continue;
    out.push({ id: r.id, body });
    if (out.length >= limit) break;
  }
  return out;
}

const units = (raw: bigint, multiplier: string | null, dp: number) =>
  multiplier !== null && /^\d+$/.test(multiplier) ? formatScaled(raw * BigInt(multiplier), UNIT_SCALE, dp) : null;

/** Briefings for one wallet; `{ pass: false }` without a pass. */
export async function briefingsFor(
  db: Db,
  d: BriefingDeps,
  l: BriefingLimits,
  address: Hex,
  kinds: number[],
  nowS: number,
): Promise<{ pass: boolean; briefings: Briefing[] }> {
  const clubs = await d.clubs(address);
  if (clubs === null) return { pass: false, briefings: [] };
  const allowed = kinds.filter((k) => l.kinds.includes(k));
  const notices = noticesFor(db, clubs, allowed, nowS - l.lookback_days * 86_400, l.max_briefings);
  const out: Briefing[] = [];
  for (const { id, body } of notices) {
    const raw = await d.balanceAt(address, body.token as Hex, body.block === null ? null : BigInt(body.block));
    if (raw === 0n) continue;
    const kind = Number(body.kind);
    // Kind 3: the multiplier moved from before to after. Kind 2: after is the scheduled value. Kind 4: before was the
    // scheduled value that was cleared, after is the multiplier that stays. Kind 5: paused features, no units.
    const [mBefore, mAfter] = kind === 4 ? [body.after, body.after] : kind === 5 ? [null, null] : [body.before, body.after];
    out.push({
      notice: id,
      kind,
      token: body.token as Hex,
      symbol: body.symbol,
      block: body.block,
      timestamp: Number(body.timestamp),
      tokens: formatScaled(raw, RAW_SCALE, l.units_dp),
      unitsBefore: units(raw, mBefore, l.units_dp),
      unitsAfter: units(raw, mAfter, l.units_dp),
      before: body.before,
      after: body.after,
      effectiveAt: body.effectiveAt ?? null,
    });
  }
  return { pass: true, briefings: out };
}
