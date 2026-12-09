// Headline counts for the README and the submission form: one read of the live /api/stats and /v1/tokens (header `x-pegang-measure: 1`, so usage counts leave it out).
// Usage: node scripts/measure/stats.mjs <base-url>
//   -> a NEW evidence/measured/stats-<YYYYMMDD>-<HHMMSS>.json per run (flag wx: never replaces an earlier run) and docs/MEASURED.md.
//        node scripts/measure/stats.mjs <base-url> --out-dir <dir>
//   -> the same file in <dir> only (the daily job runs this, so the working tree stays clean between builder sessions).
//        node scripts/measure/stats.mjs --import <file>...
//   -> records reads made with --out-dir into evidence/measured/ and docs/MEASURED.md; a read already recorded is skipped.
// The block number is the latest Base block the engine had read when it answered (latestBlock in /api/stats).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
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

/**
 * Records reads saved with --out-dir. Each file must be a stats read named after its own timestamp; a read already in
 * evidence/measured/ is skipped, so the import can run again. Returns the names recorded.
 */
export function importStats(root, files) {
  const done = [];
  for (const f of files) {
    const out = JSON.parse(readFileSync(f, 'utf8'));
    if (typeof out?.at !== 'string' || basename(f) !== statsFile(out.at)) throw new Error(`${f}: not a stats read named after its time`);
    pickStats(out, out.at, out.base);
    if (out.script !== 'scripts/measure/stats.mjs') throw new Error(`${f}: not written by stats.mjs`);
    if (existsSync(join(root, 'evidence/measured', basename(f)))) continue;
    recordStats(root, out);
    done.push(basename(f));
  }
  return done;
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--import') {
    console.log(JSON.stringify({ recorded: importStats(ROOT, args.slice(1)) }));
    return;
  }
  const [base] = args;
  const i = args.indexOf('--out-dir');
  if (!base || base.startsWith('--') || (i >= 0 && !args[i + 1])) throw new Error('usage: stats.mjs <base-url> [--out-dir <dir>] | --import <file>...');
  const res = await fetch(`${base}/api/stats`, { headers: { 'x-pegang-measure': '1', accept: 'application/json' } });
  if (!res.ok) throw new Error(`stats: HTTP ${res.status}`);
  const out = pickStats(await res.json(), new Date().toISOString(), base);
  const tok = await fetch(`${base}/v1/tokens`, { headers: { 'x-pegang-measure': '1', accept: 'application/json' } });
  if (!tok.ok) throw new Error(`tokens: HTTP ${tok.status}`);
  out.symbols = pickSymbols(await tok.json());
  console.log(JSON.stringify(out));
  if (i >= 0) writeFileSync(join(args[i + 1], statsFile(out.at)), JSON.stringify(out, null, 1) + '\n', { flag: 'wx' });
  else recordStats(ROOT, out);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
