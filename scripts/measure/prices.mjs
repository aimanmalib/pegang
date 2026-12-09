// Pool price ages on the live site (P16b, ADR 0056): one read of /v1/tokens (header `x-pegang-measure: 1`, so usage
// counts leave it out), bucketed by the age of each token's pool price against the measuring clock.
// Usage: node scripts/measure/prices.mjs <base-url>
//   -> a NEW evidence/measured/prices-<YYYYMMDD>-<HHMMSS>.json (flag wx: never replaces an earlier run); prints the summary.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOUR = 3600;

/** Ages (seconds) of every token with a pool price, in buckets, plus stale and source counts. Pure: tokens + clock in. */
export function priceAges(tokens, nowS) {
  const priced = tokens
    .filter((t) => t.priceAsOf)
    .map((t) => ({ symbol: t.symbol, asOf: t.priceAsOf, ageS: Math.max(0, Math.round(nowS - Date.parse(t.priceAsOf) / 1000)), stale: t.priceStale, source: t.priceSource }))
    .sort((a, b) => a.ageS - b.ageS || (a.symbol < b.symbol ? -1 : 1));
  const count = (f) => priced.filter(f).length;
  return {
    tokens: tokens.length,
    priced: priced.length,
    buckets: {
      upTo1h: count((p) => p.ageS <= HOUR),
      from1hTo6h: count((p) => p.ageS > HOUR && p.ageS <= 6 * HOUR),
      from6hTo24h: count((p) => p.ageS > 6 * HOUR && p.ageS <= 24 * HOUR),
      over24h: count((p) => p.ageS > 24 * HOUR),
    },
    stale: count((p) => p.stale === true),
    sources: { gecko: count((p) => p.source === 'gecko'), onchain: count((p) => p.source === 'onchain') },
    oldestS: priced.length ? priced[priced.length - 1].ageS : null,
    list: priced,
  };
}

async function main(base) {
  const res = await fetch(new URL('/v1/tokens', base), { headers: { 'x-pegang-measure': '1' } });
  if (!res.ok) throw new Error(`/v1/tokens ${res.status}`);
  const at = new Date();
  const out = { at: at.toISOString(), base: new URL(base).origin, script: 'scripts/measure/prices.mjs', ...priceAges(await res.json(), at.getTime() / 1000) };
  const stamp = out.at.slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  const file = join(ROOT, 'evidence', 'measured', `prices-${stamp}.json`);
  writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`, { flag: 'wx' });
  const summary = Object.fromEntries(Object.entries(out).filter(([k]) => k !== 'list'));
  console.log(JSON.stringify({ file: file.slice(ROOT.length + 1), ...summary }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const base = process.argv[2];
  if (!base) {
    console.error('usage: node scripts/measure/prices.mjs <base-url>');
    process.exit(2);
  }
  main(base).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
