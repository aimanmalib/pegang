// Headline counts for the README and the submission form: one read of the live /api/stats and /v1/tokens (header `x-pegang-measure: 1`, so usage counts leave it out).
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
    ...optionalStats(body),
    script: 'scripts/measure/stats.mjs',
  };
}

/**
 * Counts the submission form also needs (J2d), kept only when the answer has them: distributions and multiplier changes on
 * record, and the 7-day usage counts (already without our own measuring traffic). Absent = left out, never zero.
 */
export function optionalStats(body) {
  const out = {};
  if (Number.isInteger(body?.distributions)) out.distributions = body.distributions;
  if (Number.isInteger(body?.ratioChanges)) out.ratioChanges = body.ratioChanges;
  const u = body?.usage?.last7d;
  if (u && typeof u === 'object') out.usage7d = { ...u };
  return out;
}

/** Monitored symbols from one /v1/tokens answer, sorted; anything that is not a list of tokens with symbols is an error. */
export function pickSymbols(tokens) {
  if (!Array.isArray(tokens) || !tokens.length) throw new Error('tokens: empty or not a list');
  const out = tokens.map((t) => t?.symbol);
  if (out.some((s) => typeof s !== 'string' || !s)) throw new Error('tokens: a token without a symbol');
  return [...new Set(out)].sort();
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
  const tok = await fetch(`${base}/v1/tokens`, { headers: { 'x-pegang-measure': '1', accept: 'application/json' } });
  if (!tok.ok) throw new Error(`tokens: HTTP ${tok.status}`);
  out.symbols = pickSymbols(await tok.json());
  console.log(JSON.stringify(out));
  recordStats(ROOT, out);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
