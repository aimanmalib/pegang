// Weekly report routes: /weekly/<date>.json serves the exact hashed bytes; /api/weekly lists dates; /api/weekly/<date>
// returns the report with the X post draft in EN and BM, filled from config/i18n (weekly.post), not from code. A past or
// current Monday with no stored report answers 200 with the reason ("pending" before that Monday's run hour, else
// "no_readings"), so the page can say why; other dates are 404.
import type { FastifyInstance } from "fastify";
import type { Db } from "../engine/db.js";
import { mondayOf, type WeeklyReport } from "./report.js";
import { weeklyByDate, weeklyList } from "./store.js";

export interface WeeklyText {
  /** Post template: {date}, {count}, {widest}, {url}. */
  post: string;
  /** One token in the post: {symbol}, {max}, {min}. */
  postToken: string;
  /** Post when no token moved away from the reference: {date}, {count}, {url}. */
  postQuiet: string;
  /** Post when no token had readings for the whole weekend: {date}, {missing}, {url}. */
  postNone: string;
}

export interface WeeklyDeps {
  db: Db;
  limit: number;
  publicUrl: string;
  text: { en: WeeklyText; ms: WeeklyText };
  /** limits.json weekly.run_hour_utc and the clock, for the reason on a Monday without a report. */
  runHourUtc: number;
  nowS: () => number;
}

const pct = (g: number) => `${g >= 0 ? "+" : ""}${(g * 100).toFixed(2)}%`;
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k: string) => v[k] ?? m);

/** X post draft: the token with the widest absolute gap, facts only. */
export function weeklyPost(r: WeeklyReport, t: WeeklyText, url: string): string {
  const widest = [...r.tokens].sort((a, b) => Math.max(Math.abs(b.gapMax.gap), Math.abs(b.gapMin.gap)) - Math.max(Math.abs(a.gapMax.gap), Math.abs(a.gapMin.gap)))[0];
  const base = { date: r.date, count: String(r.tokens.length), url };
  if (r.tokens.length === 0) return fill(t.postNone, { ...base, missing: String(r.notCovered.length) });
  if (!widest || (widest.gapMax.gap === 0 && widest.gapMin.gap === 0)) return fill(t.postQuiet, base);
  return fill(t.post, { ...base, widest: fill(t.postToken, { symbol: widest.symbol, max: pct(widest.gapMax.gap), min: pct(widest.gapMin.gap) }) });
}

export function registerWeeklyRoutes(app: FastifyInstance, d: WeeklyDeps): void {
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  app.get<{ Params: { file: string } }>("/weekly/:file", async (req, reply) => {
    const m = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(req.params.file);
    if (!m) return reply.callNotFound();
    const row = weeklyByDate(d.db, m[1]!);
    if (!row) return reply.code(404).send({ error: "unknown_report" });
    return reply.header("content-type", "application/json; charset=utf-8").header("x-data-hash", row.dataHash).send(row.body);
  });

  app.get("/api/weekly", async () => weeklyList(d.db, d.limit));

  app.get<{ Params: { date: string } }>("/api/weekly/:date", async (req, reply) => {
    const date = req.params.date;
    const row = DATE.test(date) ? weeklyByDate(d.db, date) : null;
    if (!row) {
      const dayS = DATE.test(date) ? Date.parse(`${date}T00:00:00Z`) / 1000 : NaN;
      const nowS = d.nowS();
      if (!Number.isFinite(dayS) || mondayOf(dayS) !== dayS || dayS > mondayOf(nowS)) return reply.code(404).send({ error: "unknown_report" });
      return { date, report: null, reason: nowS < dayS + d.runHourUtc * 3600 ? "pending" : "no_readings" };
    }
    const report = JSON.parse(row.body) as WeeklyReport;
    const url = `${d.publicUrl}/weekly/${row.date}`;
    return {
      report,
      dataHash: row.dataHash,
      createdAt: row.createdAt,
      document: `${d.publicUrl}/weekly/${row.date}.json`,
      post: { en: weeklyPost(report, d.text.en, url), ms: weeklyPost(report, d.text.ms, url) },
    };
  });
}
