// Renders docs/MEASURED.md from evidence/measured/*.json. Every number in the document comes from those files.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const fmt = (ms) => (ms === null || ms === undefined ? 'n/a' : `${(ms / 1000).toFixed(2)} s`);

export function walletSection(m) {
  const pass = m.threePlus.p95 !== null && m.threePlus.p95 <= m.target.maxMs;
  return [
    '## Wallet lookup, cold',
    '',
    `Measured ${m.measuredAt} at Base block ${m.headBlock} by \`${m.script}\` against the ${m.base}.`,
    `Engine had read ${m.tokensRead} tokens. Sample: ${m.sampleSource}. Each wallet was looked up once (cold unless noted).`,
    '',
    '| Sample | Lookups | p50 | p95 | Max |',
    '| --- | --- | --- | --- | --- |',
    `| Wallets holding 3 or more tokens | ${m.threePlus.n} | ${fmt(m.threePlus.p50)} | ${fmt(m.threePlus.p95)} | ${fmt(m.threePlus.max)} |`,
    `| All sampled wallets | ${m.all.n} | ${fmt(m.all.p50)} | ${fmt(m.all.p95)} | ${fmt(m.all.max)} |`,
    '',
    `Target: ${m.target.metric} at most ${fmt(m.target.maxMs)}. Result: ${m.threePlus.n === 0 ? 'no sampled wallet held 3 or more tokens' : pass ? 'met' : 'not met'}.`,
    `Failed lookups: ${m.failed}.`,
    ...(m.note ? ['', m.note] : []),
    '',
  ].join('\n');
}

/** One row per run file evidence/wallet-cold-<YYYYMMDD>-<HHMM>.json, oldest first, every run kept (ADR 0031; pass = ok/n >= 0.98 and p95 < 4 s). */
export function coldSection(runs) {
  if (runs.length === 0) return '';
  const rows = runs.map((m) => {
    const pass = m.n > 0 && m.ok / m.n >= 0.98 && m.p95_ms !== null && m.p95_ms < 4000;
    return `| ${m.at} | ${m.base} | ${m.headBlock ?? 'n/a'} | ${m.n} | ${m.ok} | ${fmt(m.p50_ms)} | ${fmt(m.p95_ms)} | ${m.node_order.join(', ')} | ${pass ? 'met' : 'not met'} |`;
  });
  return [
    '## Wallet page, 50 cold lookups (ADR 0031)',
    '',
    'Distinct recent holders from Transfer logs (project wallets left out), each looked up once on the live site with `x-pegang-measure: 1`.',
    'Target: at least 98% answered with a fresh read and p95 under 4 s. No address is stored. Every run is kept, including runs that missed the target.',
    '',
    '| Measured | Site | Base block | Lookups | Fresh reads | p50 | p95 | RPC order | Target |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

/** One row per read file evidence/measured/stats-<YYYYMMDD>-<HHMMSS>.json, oldest first, every read kept. */
export function statsSection(reads) {
  if (reads.length === 0) return '';
  return [
    '## Live counts',
    '',
    'One read of `/api/stats` on the live site per row, with `x-pegang-measure: 1`. Base block = the latest block the engine had read.',
    'Notices are agent notices the engine wrote; the onchain column counts those the agent also posted on chain.',
    '',
    '| Measured | Site | Base block | Tokens read | Agent notices | Notices onchain |',
    '| --- | --- | --- | --- | --- | --- |',
    ...reads.map((r) => `| ${r.at} | ${r.base} | ${r.latestBlock} | ${r.tokensMonitored} | ${r.notices} | ${r.noticesOnchain} |`),
    '',
  ].join('\n');
}

export function renderMeasured(root) {
  const parts = ['# Measured', '', 'Generated from `evidence/measured/*.json` by `scripts/measure/`. Do not edit by hand.', ''];
  const wallet = join(root, 'evidence/measured/wallet-lookup.json');
  if (existsSync(wallet)) parts.push(walletSection(JSON.parse(readFileSync(wallet, 'utf8'))));
  const cold = readdirSync(join(root, 'evidence'))
    .filter((f) => /^wallet-cold-\d{8}-\d{4}\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(root, 'evidence', f), 'utf8')))
    .sort((a, b) => a.at.localeCompare(b.at));
  if (cold.length > 0) parts.push(coldSection(cold));
  const statsDir = join(root, 'evidence/measured');
  const stats = (existsSync(statsDir) ? readdirSync(statsDir) : [])
    .filter((f) => /^stats-\d{8}-\d{6}\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(statsDir, f), 'utf8')))
    .sort((a, b) => a.at.localeCompare(b.at));
  if (stats.length > 0) parts.push(statsSection(stats));
  return parts.join('\n');
}
