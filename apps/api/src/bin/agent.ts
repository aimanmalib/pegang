// pegang-agent process: the only writer of the engine database. Runs token sync, multiplier poll and pool prices on
// the intervals in limits.json, then the notice detector after each multiplier poll, and logs one JSON line per cycle.
// Onchain posting needs the deployed contracts (config/mainnet.json) and the notices_onchain switch; until then
// notices are recorded off-chain only. Stops cleanly on SIGTERM.
import { mkdirSync } from "node:fs";
import { noticeCycle, type NoticeSettings } from "../agent/cycle.js";
import { openNoticeTables } from "../agent/store.js";
import { loadConfig } from "../config.js";
import { httpFetchJson } from "../engine/coinbase.js";
import { openDb } from "../engine/db.js";
import { loadEngineSettings, startEngine } from "../engine/index.js";
import { openWeeklyTable } from "../weekly/store.js";
import { weeklyCycle } from "../weekly/schedule.js";
import type { WeeklyLimits } from "../weekly/report.js";
import { dataDir, engineDbPath, errorText, httpGet, log, productionReaders } from "./runtime.js";

mkdirSync(dataDir(), { recursive: true });
const db = openDb(engineDbPath());
openNoticeTables(db);
openWeeklyTable(db);
const { mainnet, limits } = loadEngineSettings();
const { chain } = productionReaders(mainnet);
const flags = loadConfig<{ notices_onchain: boolean }>("flags");
const lim = loadConfig<{ agent: { notices_per_day: number; attester_min_notices: number }; web: { public_url: string }; weekly: WeeklyLimits }>("limits");
const notices: NoticeSettings = {
  // No poster exists before the mainnet deploy (P2d), so the switch cannot post yet; it only marks notices queued.
  onchain: false,
  perDay: lim.agent.notices_per_day,
  attesterMinNotices: lim.agent.attester_min_notices,
  publicUrl: lim.web.public_url,
};
if (flags.notices_onchain) log("notices_onchain_unavailable", { reason: "no deployed contracts" });

let noticeBusy = false;
const runNotices = async () => {
  if (noticeBusy) return;
  noticeBusy = true;
  try {
    const r = await noticeCycle(db, notices, new Date(), null);
    log("notices", { seeded: r.seeded, events: r.events.length, recorded: r.recorded, posted: r.posted, queued: r.queued });
    for (const reason of r.warns) log("agent_warn", { reason });
  } catch (e) {
    log("error", { task: "notices", message: errorText(e) });
  } finally {
    noticeBusy = false;
  }
};

// Weekly report (PRD 4.6.4): checked on an interval inside this container; it builds once per Monday.
const runWeekly = () => {
  try {
    const r = weeklyCycle(db, lim.weekly, new Date(), notices.onchain);
    if (r.outcome !== "wait" && r.outcome !== "exists") log("weekly", { ...r });
  } catch (e) {
    log("error", { task: "weekly", message: errorText(e) });
  }
};
const weeklyTimer = setInterval(runWeekly, lim.weekly.check_interval_s * 1000);
runWeekly();

const stop = startEngine({
  db,
  readers: chain,
  fetchJson: httpFetchJson,
  httpGet,
  mainnet,
  limits,
  onPoll: (r) => {
    log("poll", { ...r });
    void runNotices();
  },
  onPrices: (r) => log("prices", { ...r }),
  onError: (task, e) => log("error", { task, message: errorText(e) }),
});
log("agent_started", { db: engineDbPath() });

const shutdown = () => {
  clearInterval(weeklyTimer);
  stop();
  db.close();
  log("agent_stopped");
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
