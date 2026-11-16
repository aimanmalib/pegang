// Weekly schedule inside pegang-agent (no cron, no sleep): every check_interval_s the agent calls weeklyCycle. From
// Monday run_hour_utc it builds that Monday's report once. A report needs at least one token whose ticks cover the
// weekend, so the first report is the first Monday after a fully covered weekend (PRD 4.6.4). A kind 6 notice is
// recorded only when notices go on chain (the contracts are live).
import { zeroAddress } from "viem";
import type { Db } from "../engine/db.js";
import { insertNotice, tokensNow } from "../agent/store.js";
import { buildWeekly, isoDate, mondayOf, type WeeklyLimits } from "./report.js";
import { saveWeekly, weeklyByDate } from "./store.js";

export type WeeklyOutcome = "wait" | "exists" | "not_covered" | "built";

export interface WeeklyCycleResult {
  outcome: WeeklyOutcome;
  date: string;
  noticeId: number | null;
}

export function weeklyCycle(db: Db, l: WeeklyLimits, now: Date, onchain: boolean): WeeklyCycleResult {
  const nowS = Math.floor(now.getTime() / 1000);
  const monday = mondayOf(nowS);
  const date = isoDate(monday);
  const res = (outcome: WeeklyOutcome, noticeId: number | null = null) => ({ outcome, date, noticeId });
  if (nowS < monday + l.run_hour_utc * 3600) return res("wait");
  if (weeklyByDate(db, date)) return res("exists");
  const report = buildWeekly(db, tokensNow(db), monday, l);
  if (report.tokens.length === 0) return res("not_covered");
  return db.transaction(() => {
    const row = saveWeekly(db, report, now.toISOString());
    if (!row) return res("exists");
    const id = onchain
      ? insertNotice(
          db,
          { kind: 6, token: zeroAddress, symbol: "WEEKLY", ref: date, before: null, after: row.dataHash, block: null, timestamp: nowS, source: "weekly_report" },
          "queued",
          now.toISOString(),
        )
      : null;
    return res("built", id);
  })();
}
