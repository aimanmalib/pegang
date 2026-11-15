// Measures cold wallet lookup time (PRD 2.2: /w/<address>, cold, 3 tokens, target p95 <= 4 s) against a running deploy.
// Sample wallets come from recent Transfer logs of the tokens the engine has read (public logs host from
// config/mainnet.json); wallets that received the most distinct tokens are tried first. Each wallet is looked up once
// (first lookup = cold: no position cache, no archive cache for it), paced under the per-IP limit in limits.json.
// Usage: node scripts/measure/wallet-lookup.mjs <base-url> [wallets=20] [blocks=20000]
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

async function rpc(url, method, params) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  if (res.status === 403 || res.status === 429) throw new Error(`stop: ${new URL(url).host} answered HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`${method}: ${body.error.message}`);
  return body.result;
}

async function main() {
  const [base, nArg, blocksArg] = process.argv.slice(2);
  if (!base) throw new Error('usage: wallet-lookup.mjs <base-url> [wallets] [blocks]');
  const want = Number(nArg ?? 20);
  const span = BigInt(blocksArg ?? 20000);
  const mainnet = json('config/mainnet.json');
  const perMinute = json('config/limits.json').lookup.per_ip_per_minute;
  const tokens = (await (await fetch(`${base}/api/tokens`)).json()).filter((t) => t.multiplier !== null);
  const head = BigInt(await rpc(mainnet.rpc.primary, 'eth_blockNumber', []));
  const logs = [];
  for (let to = head; to > head - span; to -= 5000n) {
    const from = to - 4999n;
    logs.push(...(await rpc(mainnet.rpc.logs, 'eth_getLogs', [{ address: tokens.map((t) => t.address), fromBlock: '0x' + from.toString(16), toBlock: '0x' + to.toString(16), topics: [TRANSFER] }])));
  }
  const sample = rankRecipients(logs).slice(0, want);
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
  const three = ok.filter((r) => r.tokens >= 3).map((r) => r.ms);
  const out = {
    measuredAt: new Date().toISOString(),
    script: 'scripts/measure/wallet-lookup.mjs',
    base: 'pegang-api container on the host network (no CDN, no public route)',
    headBlock: head.toString(),
    tokensRead: tokens.length,
    target: { metric: 'p95 cold /api/w, wallets holding >= 3 tokens', maxMs: 4000 },
    all: { n: ok.length, p50: percentile(ok.map((r) => r.ms), 50), p95: percentile(ok.map((r) => r.ms), 95), max: Math.max(...ok.map((r) => r.ms)) },
    threePlus: { n: three.length, p50: percentile(three, 50), p95: percentile(three, 95), max: three.length ? Math.max(...three) : null },
    failed: runs.length - ok.length,
    runs: runs.map((r) => ({ ...r, wallet: `${r.wallet.slice(0, 6)}…${r.wallet.slice(-4)}` })),
  };
  mkdirSync(join(ROOT, 'evidence/measured'), { recursive: true });
  writeFileSync(join(ROOT, 'evidence/measured/wallet-lookup.json'), JSON.stringify(out, null, 1) + '\n');
  writeFileSync(join(ROOT, 'docs/MEASURED.md'), renderMeasured(ROOT));
  console.log(JSON.stringify({ all: out.all, threePlus: out.threePlus, failed: out.failed, headBlock: out.headBlock, tokensRead: out.tokensRead }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
