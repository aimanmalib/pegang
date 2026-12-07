// JR1 / ADR 0031: 50 cold wallet lookups on the live site. Sample = distinct recipients of recent Transfer logs of the tokens the
// engine reads (real holders; the project wallets in config are left out), newest blocks first, one logs call per second from the
// public hosts in config/mainnet.json (a host that answers 403/429 is dropped, house rule D11). Each wallet is looked up once with
// the header `x-pegang-measure: 1` (usage counts leave it out), paced under limits.json lookup.per_ip_per_minute.
// No address is written: the result holds counts and timings only.
// Usage: node scripts/measure/wallet-cold.mjs <base-url> [wallets=50] [maxBlocks=20000] [range=50]
//   -> a NEW evidence/wallet-cold-<YYYYMMDD>-<HHMM>.json per run (never overwrites an earlier run), the day index
//      evidence/wallet-cold-<YYYYMMDD>.json (derived: every run of the day, top-level fields = latest run) and docs/MEASURED.md
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderMeasured } from './render.mjs';
import { percentile, rankRecipients, rpc } from './wallet-lookup.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const json = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Lower-cased addresses the project controls (config wallets), never part of a sample. */
export function projectWallets(mainnet) {
  return new Set(Object.values(mainnet.wallets ?? {}).filter((v) => typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v)).map((v) => v.toLowerCase()));
}

/** Passes the measure: answered 200 with a fresh read (not the stale last good read). */
export const isOk = (r) => r.status === 200 && r.stale !== true;

/** Evidence file name for one run, from its UTC timestamp: wallet-cold-<YYYYMMDD>-<HHMM>.json. */
export const runFile = (at) => `wallet-cold-${at.slice(0, 10).replaceAll('-', '')}-${at.slice(11, 16).replace(':', '')}.json`;

const met = (m) => m.n > 0 && m.ok / m.n >= 0.98 && m.p95_ms !== null && m.p95_ms < 4000;

/** Day index, rebuilt from the run files of that day: lists every run (met or not); top-level numbers are the latest run, named as such. */
export function dayIndex(root, day) {
  const runs = readdirSync(join(root, 'evidence'))
    .filter((f) => f.startsWith(`wallet-cold-${day}-`) && /^wallet-cold-\d{8}-\d{4}\.json$/.test(f))
    .map((f) => ({ file: `evidence/${f}`, ...JSON.parse(readFileSync(join(root, 'evidence', f), 'utf8')) }))
    .sort((a, b) => a.at.localeCompare(b.at));
  const last = runs[runs.length - 1];
  const { file, ...latest } = last;
  return {
    ...latest,
    selection: `top-level fields are the latest of ${runs.length} run(s) on ${day}; every run is listed in runs`,
    latest_file: file,
    runs: runs.map((r) => ({ file: r.file, at: r.at, headBlock: r.headBlock, n: r.n, ok: r.ok, p50_ms: r.p50_ms, p95_ms: r.p95_ms, met: met(r) })),
  };
}

/** Adds one run to evidence/ and re-renders the day index and docs/MEASURED.md. Fails rather than replace an earlier run (flag wx). */
export function recordRun(root, out) {
  const file = join(root, 'evidence', runFile(out.at));
  writeFileSync(file, JSON.stringify(out, null, 1) + '\n', { flag: 'wx' });
  const day = out.at.slice(0, 10).replaceAll('-', '');
  writeFileSync(join(root, 'evidence', `wallet-cold-${day}.json`), JSON.stringify(dayIndex(root, day), null, 1) + '\n');
  writeFileSync(join(root, 'docs/MEASURED.md'), renderMeasured(root));
  return file;
}

async function main() {
  const [base, nArg, maxArg, rangeArg] = process.argv.slice(2);
  if (!base) throw new Error('usage: wallet-cold.mjs <base-url> [wallets] [maxBlocks] [range]');
  const want = Number(nArg ?? 50);
  const maxSpan = BigInt(maxArg ?? 20000);
  const range = BigInt(rangeArg ?? 50);
  const mainnet = json('config/mainnet.json');
  const perMinute = json('config/limits.json').lookup.per_ip_per_minute;
  const own = projectWallets(mainnet);
  const tokens = (await (await fetch(`${base}/api/tokens`)).json()).filter((t) => t.multiplier !== null);
  const hosts = [...new Set([mainnet.rpc.logs, mainnet.rpc.primary, ...mainnet.rpc.fallbacks])];
  const call = async (method, params) => {
    while (hosts.length > 0) {
      try {
        return await rpc(hosts[0], method, params);
      } catch (e) {
        if (!String(e.message).startsWith('stop:')) throw e;
        console.error(e.message, '- host dropped');
        hosts.shift();
      }
    }
    throw new Error('every public host refused');
  };
  const head = BigInt(await call('eth_blockNumber', []));
  const logs = [];
  let sample = [];
  for (let to = head; to > head - maxSpan && sample.length < want; to -= range) {
    const from = to - range + 1n;
    logs.push(...(await call('eth_getLogs', [{ address: tokens.map((t) => t.address), fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16), topics: [TRANSFER] }])));
    sample = rankRecipients(logs).filter((s) => !own.has(s.wallet));
    await sleep(1000);
  }
  sample = sample.slice(0, want);
  const gapMs = Math.ceil(60_000 / Math.max(1, perMinute - 2));
  const runs = [];
  for (const s of sample) {
    const t0 = performance.now();
    let status = 0;
    let stale = false;
    try {
      const res = await fetch(`${base}/api/w/${s.wallet}`, { headers: { 'x-pegang-measure': '1', accept: 'application/json' } });
      status = res.status;
      const body = res.ok ? await res.json() : null;
      stale = body?.stale === true;
    } catch {
      // network failure: status stays 0
    }
    runs.push({ status, stale, ms: Math.round(performance.now() - t0) });
    await sleep(gapMs);
  }
  const ok = runs.filter(isOk);
  const at = new Date().toISOString();
  const out = {
    n: runs.length,
    ok: ok.length,
    p95_ms: percentile(runs.map((r) => r.ms), 95),
    p50_ms: percentile(runs.map((r) => r.ms), 50),
    at,
    node_order: [mainnet.rpc.primary, ...mainnet.rpc.fallbacks].map((u) => new URL(u).host),
    headBlock: head.toString(),
    base: new URL(base).origin,
    statuses: Object.fromEntries([...new Set(runs.map((r) => r.status))].map((s) => [s, runs.filter((r) => r.status === s).length])),
    stale: runs.filter((r) => r.stale).length,
    script: 'scripts/measure/wallet-cold.mjs',
  };
  console.log(JSON.stringify(out));
  recordRun(ROOT, out);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
