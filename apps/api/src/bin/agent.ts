// pegang-agent process: the only writer of the engine database. Runs token sync, multiplier poll and pool prices on
// the intervals in limits.json, then the notice detector after each multiplier poll, and logs one JSON line per cycle.
// Onchain posting (Base Sepolia, SP4b) needs the notices_onchain switch, the agent contract in config/sepolia.json and
// the Sepolia attester key in PEGANG_SEPOLIA_ATTESTER_KEY; otherwise notices are recorded off-chain only. Stops cleanly on SIGTERM.
import { mkdirSync } from "node:fs";
import { noticeCycle, type NoticeSettings } from "../agent/cycle.js";
import { noticeSettings, sepoliaPoster, type AgentLimits } from "../agent/setup.js";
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
const lim = loadConfig<{ agent: AgentLimits; web: { public_url: string }; weekly: WeeklyLimits }>("limits");
const chainSide = sepoliaPoster({ on: flags.notices_onchain, key: process.env.PEGANG_SEPOLIA_ATTESTER_KEY, limits: lim.agent });
const poster = "poster" in chainSide ? chainSide.poster : null;
const notices: NoticeSettings = noticeSettings(lim.agent, lim.web.public_url, poster !== null, "poster" in chainSide ? chainSide.fromId : Number.MAX_SAFE_INTEGER);
if ("off" in chainSide && flags.notices_onchain) log("notices_onchain_unavailable", { reason: chainSide.off });

let noticeBusy = false;
const runNotices = async () => {
  if (noticeBusy) return;
  noticeBusy = true;
  try {
    const r = await noticeCycle(db, notices, new Date(), poster);
    log("notices", { seeded: r.seeded, events: r.events.length, recorded: r.recorded, posted: r.posted, reconciled: r.reconciled, waiting: r.waiting, queued: r.queued });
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
