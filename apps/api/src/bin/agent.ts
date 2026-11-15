// pegang-agent process: the only writer of the engine database. Runs token sync, multiplier poll and pool prices on
// the intervals in limits.json and logs one JSON line per cycle. Stops cleanly on SIGTERM.
import { mkdirSync } from "node:fs";
import { httpFetchJson } from "../engine/coinbase.js";
import { openDb } from "../engine/db.js";
import { loadEngineSettings, startEngine } from "../engine/index.js";
import { dataDir, engineDbPath, errorText, httpGet, log, productionReaders } from "./runtime.js";

mkdirSync(dataDir(), { recursive: true });
const db = openDb(engineDbPath());
const { mainnet, limits } = loadEngineSettings();
const { chain } = productionReaders(mainnet);

const stop = startEngine({
  db,
  readers: chain,
  fetchJson: httpFetchJson,
  httpGet,
  mainnet,
  limits,
  onPoll: (r) => log("poll", { ...r }),
  onPrices: (r) => log("prices", { ...r }),
  onError: (task, e) => log("error", { task, message: errorText(e) }),
});
log("agent_started", { db: engineDbPath() });

const shutdown = () => {
  stop();
  db.close();
  log("agent_stopped");
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
