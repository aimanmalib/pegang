// Feed arrangement (H3): multiplier notices first, routine notices (new token minted) folded into one entry per UTC day.
// Which kinds go first and which are folded comes from config/limits.json web.feed_groups; the code holds no kind list.
import type { Db } from "../engine/db.js";
import { hasNoticeTables, noticesByKinds, type NoticeRow } from "../agent/store.js";

export interface FeedGrouping {
  /** Notice kinds listed above everything else, newest first (scheduled, changed, withdrawn multiplier updates). */
  priority_kinds: number[];
  /** Notice kinds folded into one entry per UTC day. */
  group_kinds: number[];
  /** How many non-priority notices are read to build the day groups. */
  scan_limit: number;
}

export type FeedEntry =
  | { type: "notice"; notice: NoticeRow }
  | { type: "group"; kind: number; day: string; notices: NoticeRow[] };

/** UTC calendar day (YYYY-MM-DD) of an ISO timestamp; the site shows dates in UTC too. */
export const utcDay = (iso: string): string => new Date(iso).toISOString().slice(0, 10);

/**
 * Pure arrangement: priority notices first (newest first), then the rest newest first, where notices of a group kind
 * on the same UTC day become one entry (a day with a single such notice stays a plain notice). At most `limit` entries.
 */
export function arrangeFeed(priority: NoticeRow[], rest: NoticeRow[], g: FeedGrouping, limit: number): FeedEntry[] {
  const byNewest = (a: NoticeRow, b: NoticeRow) => b.id - a.id;
  const out: FeedEntry[] = [...priority].sort(byNewest).map((notice) => ({ type: "notice", notice }));
  const groups = new Map<string, { kind: number; day: string; notices: NoticeRow[] }>();
  const tail: { at: number; entry: FeedEntry }[] = [];
  for (const n of [...rest].sort(byNewest)) {
    if (!g.group_kinds.includes(n.kind)) {
      tail.push({ at: n.id, entry: { type: "notice", notice: n } });
      continue;
    }
    const key = `${n.kind}:${utcDay(n.createdAt)}`;
    const found = groups.get(key);
    if (found) found.notices.push(n);
    else {
      const grp = { kind: n.kind, day: utcDay(n.createdAt), notices: [n] };
      groups.set(key, grp);
      tail.push({ at: n.id, entry: { type: "group", ...grp } });
    }
  }
  for (const t of tail) {
    const e = t.entry;
    out.push(e.type === "group" && e.notices.length === 1 ? { type: "notice", notice: e.notices[0]! } : e);
  }
  return out.slice(0, limit);
}

/** Reads the notice table and arranges it; empty before the agent creates the tables. */
export function groupedFeed(db: Db, g: FeedGrouping, limit: number): FeedEntry[] {
  if (!hasNoticeTables(db)) return [];
  const priority = noticesByKinds(db, g.priority_kinds, true, limit);
  const rest = noticesByKinds(db, g.priority_kinds, false, g.scan_limit);
  return arrangeFeed(priority, rest, g, limit);
}
