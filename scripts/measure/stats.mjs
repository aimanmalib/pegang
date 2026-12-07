// Headline counts for the README: one read of the live /api/stats (header `x-pegang-measure: 1`, so usage counts leave it out).
// Usage: node scripts/measure/stats.mjs <base-url>
//   -> a NEW evidence/measured/stats-<YYYYMMDD>-<HHMMSS>.json per run (flag wx: never replaces an earlier run) and docs/MEASURED.md.
// The block number is the latest Base block the engine had read when it answered (latestBlock in /api/stats).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderMeasured } from './render.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Evidence file name for one stats read, from its UTC timestamp (seconds included, so two reads in one minute both stay). */
export const statsFile = (at) => `stats-${at.slice(0, 10).replaceAll('-', '')}-${at.slice(11, 19).replaceAll(':', '')}.json`;

/** The fields kept from one /api/stats answer; anything missing is an error rather than a guessed number. */
export function pickStats(body, at, base) {
  for (const k of ['latestBlock', 'tokensMonitored', 'notices', 'noticesOnchain']) {
    if (body?.[k] === undefined || body[k] === null) throw new Error(`stats: ${k} missing`);
  }
  return {
    at,
    base: new URL(base).origin,
    latestBlock: String(body.latestBlock),
    tokensMonitored: body.tokensMonitored,
    notices: body.notices,
    noticesOnchain: body.noticesOnchain,
    script: 'scripts/measure/stats.mjs',
  };
}

/** Adds one read to evidence/measured/ and re-renders docs/MEASURED.md. Fails rather than replace an earlier read. */
export function recordStats(root, out) {
  const file = join(root, 'evidence/measured', statsFile(out.at));
  writeFileSync(file, JSON.stringify(out, null, 1) + '\n', { flag: 'wx' });
  writeFileSync(join(root, 'docs/MEASURED.md'), renderMeasured(root));
  return file;
}

async function main() {
  const [base] = process.argv.slice(2);
  if (!base) throw new Error('usage: stats.mjs <base-url>');
  const res = await fetch(`${base}/api/stats`, { headers: { 'x-pegang-measure': '1', accept: 'application/json' } });
  if (!res.ok) throw new Error(`stats: HTTP ${res.status}`);
  const out = pickStats(await res.json(), new Date().toISOString(), base);
  console.log(JSON.stringify(out));
  recordStats(ROOT, out);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
