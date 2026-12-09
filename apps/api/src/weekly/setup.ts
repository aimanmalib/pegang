// Builds the weekly route dependencies from config (limits.json weekly, web.public_url; i18n weekly.*).
import { loadConfig, loadMessages } from "../config.js";
import type { Db } from "../engine/db.js";
import type { WeeklyLimits } from "./report.js";
import type { WeeklyDeps, WeeklyText } from "./routes.js";

export function weeklyDeps(db: Db): WeeklyDeps {
  const l = loadConfig<{ weekly: WeeklyLimits; web: { public_url: string } }>("limits");
  const text = (lang: "en" | "ms") => (loadMessages(lang) as { weekly: WeeklyText }).weekly;
  return {
    db,
    limit: l.weekly.list_limit,
    publicUrl: l.web.public_url,
    text: { en: text("en"), ms: text("ms") },
    runHourUtc: l.weekly.run_hour_utc,
    nowS: () => Math.floor(Date.now() / 1000),
  };
}
