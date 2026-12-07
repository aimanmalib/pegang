// Measures cold wallet lookup time (PRD 2.2: /w/<address>, cold, 3 tokens, target p95 <= 4 s) against a running deploy.
// Sample wallets come from recent Transfer logs of the tokens the engine has read, in short block ranges, one call per
// second, from the public hosts in config/mainnet.json in order; a host that answers 403 or 429 is dropped, never retried; wallets that received the most distinct tokens are tried first. Each wallet is looked up once
// (first lookup = cold: no position cache, no archive cache for it), paced under the per-IP limit in limits.json.
// Usage: node scripts/measure/wallet-lookup.mjs <base-url> [wallets=20] [blocks=3000] [range=50] [host]
//   host: start from this host of config/mainnet.json (skips hosts that refused earlier); range: blocks per logs call
//   host `recorded`: no logs query; sample = the recorded holders in evidence/fixtures/positions.json (used when every
//   public host refuses log queries)
//   -> evidence/measured/wallet-lookup.json and docs/MEASURED.md (generated from evidence/measured/*.json)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderMeasured } from './render.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const json = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const ZERO = '0x' + '0'.repeat(40);

export function percentile(values, p) {
  const s = [...values].sort((a, b) => a - b);
  if (s.length === 0) return null;
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
}

/** Where the lookups went, as written in MEASURED: an https origin is the public site behind Cloudflare, anything else the container. */
export function describeBase(url) {
  const u = new URL(url);
  return u.protocol === 'https:' ? `public site ${u.origin} (through Cloudflare, from the host)` : 'pegang-api container on the host network (no CDN, no public route)';
}

/** Recipients ordered by the number of distinct tokens they received, most first; ties keep first-seen order. */
export function rankRecipients(logs) {
  const seen = new Map();
  for (const l of logs) {
    const to = '0x' + l.topics[2].slice(26).toLowerCase();
    if (to === ZERO) continue;
    if (!seen.has(to)) seen.set(to, new Set());
    seen.get(to).add(l.address.toLowerCase());
  }
  return [...seen.entries()].sort((a, b) => b[1].size - a[1].size).map(([w, t]) => ({ wallet: w, tokensSeen: t.size }));
}

export async function rpc(url, method, params) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  if (res.status === 403 || res.status === 429) throw new Error(`stop: ${new URL(url).host} answered HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error).slice(0, 200)}`);
  return body.result;
}

async function main() {
  const [base, nArg, blocksArg, rangeArg, hostArg] = process.argv.slice(2);
  if (!base) throw new Error('usage: wallet-lookup.mjs <base-url> [wallets] [blocks]');
  const want = Number(nArg ?? 20);
  const span = BigInt(blocksArg ?? 3000);
  const range = BigInt(rangeArg ?? 50);
  const mainnet = json('config/mainnet.json');
  const perMinute = json('config/limits.json').lookup.per_ip_per_minute;
  const tokens = (await (await fetch(`${base}/api/tokens`)).json()).filter((t) => t.multiplier !== null);
  let sample;
  let sampleSource;
  const all = [...new Set([mainnet.rpc.logs, mainnet.rpc.primary, ...mainnet.rpc.fallbacks])];
  if (hostArg && hostArg !== 'recorded' && !all.includes(hostArg)) throw new Error(`${hostArg} is not a host in config/mainnet.json`);
  const hosts = hostArg && hostArg !== 'recorded' ? all.slice(all.indexOf(hostArg)) : all;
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
  let head = null;
  let note = null;
  if (hostArg === 'recorded') {
    note = 'Wallets holding 3 or more tokens are found through a recent Transfer log query. When this run was made every public host in config/mainnet.json refused that query (HTTP 403 or 429), so the sample is the recorded holders and the 3-token figure is still open.';
    sample = [...new Set(json('evidence/fixtures/positions.json').holders.map((h) => h.holder.toLowerCase()))].map((wallet) => ({ wallet }));
    sampleSource = 'recorded holders in evidence/fixtures/positions.json';
  } else {
  head = BigInt(await call('eth_blockNumber', []));
  const logs = [];
  for (let to = head; to > head - span; to -= range) {
    const from = to - range + 1n;
    logs.push(...(await call('eth_getLogs', [{ address: tokens.map((t) => t.address), fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16), topics: [TRANSFER] }])));
    await new Promise((r) => setTimeout(r, 1000));
  }
  sample = rankRecipients(logs).slice(0, want);
  sampleSource = `recipients of Transfer logs over the last ${span} blocks, most distinct tokens first`;
  }
  const gapMs = Math.ceil(60_000 / Math.max(1, perMinute - 2));
  const runs = [];
  for (const s of sample) {
    const t0 = performance.now();
    const res = await fetch(`${base}/api/w/${s.wallet}`);
    const ms = Math.round(performance.now() - t0);
    const body = res.ok ? await res.json() : null;
    runs.push({ wallet: s.wallet, status: res.status, ms, tokens: body ? body.tokens.length : null, block: body?.block ?? null });
    await new Promise((r) => setTimeout(r, gapMs));
  }
  const ok = runs.filter((r) => r.status === 200);
  if (head === null) head = BigInt(Math.max(...ok.map((r) => Number(r.block))));
  const three = ok.filter((r) => r.tokens >= 3).map((r) => r.ms);
  const out = {
    measuredAt: new Date().toISOString(),
    script: 'scripts/measure/wallet-lookup.mjs',
    base: describeBase(base),
    headBlock: head.toString(),
    sampleSource,
    tokensRead: tokens.length,
    target: { metric: 'p95 cold /api/w, wallets holding >= 3 tokens', maxMs: 4000 },
    all: { n: ok.length, p50: percentile(ok.map((r) => r.ms), 50), p95: percentile(ok.map((r) => r.ms), 95), max: Math.max(...ok.map((r) => r.ms)) },
    threePlus: { n: three.length, p50: percentile(three, 50), p95: percentile(three, 95), max: three.length ? Math.max(...three) : null },
    failed: runs.length - ok.length,
    note,
    runs: runs.map((r) => ({ ...r, wallet: `${r.wallet.slice(0, 6)}…${r.wallet.slice(-4)}` })),
  };
  mkdirSync(join(ROOT, 'evidence/measured'), { recursive: true });
  writeFileSync(join(ROOT, 'evidence/measured/wallet-lookup.json'), JSON.stringify(out, null, 1) + '\n');
  writeFileSync(join(ROOT, 'docs/MEASURED.md'), renderMeasured(ROOT));
  console.log(JSON.stringify({ all: out.all, threePlus: out.threePlus, failed: out.failed, headBlock: out.headBlock, tokensRead: out.tokensRead }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
