// Renders docs/MEASURED.md from evidence/measured/*.json. Every number in the document comes from those files.
import { readFileSync, existsSync } from 'node:fs';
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

export function renderMeasured(root) {
  const parts = ['# Measured', '', 'Generated from `evidence/measured/*.json` by `scripts/measure/`. Do not edit by hand.', ''];
  const wallet = join(root, 'evidence/measured/wallet-lookup.json');
  if (existsSync(wallet)) parts.push(walletSection(JSON.parse(readFileSync(wallet, 'utf8'))));
  return parts.join('\n');
}
