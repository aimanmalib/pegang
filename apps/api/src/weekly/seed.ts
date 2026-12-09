// Preview and test seed: loads recorded pool ticks (evidence/fixtures/pool-ticks-*.json) with their single reference
// reading, then builds and stores one report whose weekend window is the recorded span. Never used by the agent.
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import { tokensNow } from "../agent/store.js";
import { buildWeekly, mondayOf, type WeeklyLimits } from "./report.js";
import { openWeeklyTable, saveWeekly } from "./store.js";

export interface RecordedTicks {
  tokens: { symbol: string; address: Hex; nav_price: number; nav_updated_at: string }[];
  ticks: [Hex, number, number, number | null, number | null][];
}

export function seedWeekly(db: Db, rec: RecordedTicks): void {
  openWeeklyTable(db);
  const nav = new Map(rec.tokens.map((t) => [t.address, t]));
  const pool = db.prepare("INSERT OR REPLACE INTO pool_ticks (address, ts, pool_price, reserve_usd, volume_24h) VALUES (?, ?, ?, ?, ?)");
  const ref = db.prepare("INSERT OR REPLACE INTO nav_ticks VALUES (?, ?, ?, ?)");
  db.transaction(() => {
    for (const [a, ts, price, reserve, vol] of rec.ticks) {
      pool.run(a, ts, price, reserve, vol);
      ref.run(a, ts, nav.get(a)!.nav_price, nav.get(a)!.nav_updated_at);
    }
  })();
  const ts = [...new Set(rec.ticks.map((t) => t[1]))].sort((a, b) => a - b);
  const first = ts[0]!;
  const last = ts[ts.length - 1]!;
  const monday = mondayOf(last) === mondayOf(first) ? mondayOf(last) + 7 * 86_400 : mondayOf(last);
  const gaps = ts.slice(1).map((t, i) => t - ts[i]!);
  const l: WeeklyLimits = { weekend_from_h: (first - monday) / 3600, weekend_to_h: (last - monday) / 3600, run_hour_utc: 0, coverage_max_gap_s: Math.max(...gaps), check_interval_s: 0, list_limit: 0 };
  saveWeekly(db, buildWeekly(db, tokensNow(db), monday, l), new Date(last * 1000).toISOString());
}
