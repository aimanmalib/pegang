// Measures holder counts for build-in-public posts from the public GeckoTerminal token info API (no key).
// Usage: node scripts/bip/holders.mjs NVDAc [AAPLc ...] [--out evidence/bip/<file>.json]  (default evidence/bip/holders.json)
// A dated post keeps its own file so re-measuring for a later post never changes the facts of an earlier one.
// Token addresses come from evidence/vectors.json; one request per token, no retries (403/429 = stop).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

const DEFAULT_OUT = 'evidence/bip/holders.json';

/** Splits argv into symbols and the output path. */
export function parseArgs(argv) {
  const i = argv.indexOf('--out');
  const out = i >= 0 ? argv[i + 1] : DEFAULT_OUT;
  if (!out || !/^evidence\/bip\/[\w.-]+\.json$/.test(out)) throw new Error('holders: --out must be evidence/bip/<name>.json');
  const symbols = argv.filter((a, k) => a !== '--out' && (i < 0 || k !== i + 1));
  return { symbols, out };
}

export function addressFor(symbol, vectors) {
  const hit = vectors.vectors.find((v) => v.symbol === symbol);
  if (!hit) throw new Error(`holders: ${symbol} has no address in evidence/vectors.json`);
  return hit.address;
}

/** Picks the holder count out of a GeckoTerminal /tokens/{address}/info body. */
export function parseHolders(body) {
  const h = body?.data?.attributes?.holders;
  if (!h || typeof h.count !== 'number') throw new Error('holders: response has no holders.count');
  return { holders: h.count, lastUpdated: h.last_updated ?? null };
}

async function main(argv) {
  const { symbols, out: OUT } = parseArgs(argv);
  if (symbols.length === 0) throw new Error('usage: node scripts/bip/holders.mjs <SYMBOL> [...]');
  const api = readJson('config/mainnet.json').geckoTerminalApi;
  const vectors = readJson('evidence/vectors.json');
  const tokens = {};
  for (const symbol of symbols) {
    const address = addressFor(symbol, vectors);
    const url = `${api}/networks/base/tokens/${address}/info`;
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    if (res.status === 403 || res.status === 429) throw new Error(`stop: GeckoTerminal answered HTTP ${res.status}`);
    if (!res.ok) throw new Error(`holders: HTTP ${res.status} for ${symbol}`);
    tokens[symbol] = { address, ...parseHolders(await res.json()) };
  }
  const out = { measuredAt: new Date().toISOString(), source: `${api}/networks/base/tokens/{address}/info`, tokens };
  mkdirSync(join(ROOT, dirname(OUT)), { recursive: true });
  writeFileSync(join(ROOT, OUT), `${JSON.stringify(out, null, 2)}\n`);
  for (const [s, t] of Object.entries(tokens)) console.log(`${s}: ${t.holders} holders (source updated ${t.lastUpdated})`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
