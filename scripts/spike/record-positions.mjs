// Read-only recorder for the dividend accuracy test (PRD 2.2, 4.4.5) and the pool price parser (PRD 4.4.4).
// For each vector change block b it takes public pool contracts (GeckoTerminal) as holders, keeps holders whose raw
// balance is the same at b-1 and b (so the chain's own balanceOfUI difference is the dividend), and records:
//   balanceOf + balanceOfUI at b-1 and b, plus one GeckoTerminal tokens/multi answer for the vector tokens.
// Usage: node scripts/spike/record-positions.mjs   (writes evidence/fixtures/positions.json)
// House rule D11: public documented endpoints only; 403/429 stops the run (see rpc.mjs).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRecorder, hex } from './rpc.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const readJson = (rel) => JSON.parse(readFileSync(join(root, rel), 'utf8'));
const mainnet = readJson('config/mainnet.json');
const vectors = readJson('evidence/vectors.json');

const HOLDERS_PER_VECTOR = 2;
const CANDIDATES = 20;
const pad = (a) => a.toLowerCase().replace(/^0x/, '').padStart(64, '0');

const gecko = async (path) => {
  const res = await fetch(`${mainnet.geckoTerminalApi}${path}`, { headers: { accept: 'application/json' } });
  if (res.status === 403 || res.status === 429) throw new Error(`stop: GeckoTerminal answered HTTP ${res.status}`);
  if (!res.ok) throw new Error(`GeckoTerminal ${path}: HTTP ${res.status}`);
  return { status: res.status, body: await res.json() };
};

/**
 * Holder candidates without eth_getLogs (both public log hosts refused range queries on 15 Nov 2026: publicnode 403,
 * mainnet.base.org 429). Pool contracts listed by GeckoTerminal hold the token; a pool whose raw balance did not move
 * between b-1 and b is a valid public holder for the accuracy check.
 */
async function candidates(token) {
  const { body } = await gecko(`/networks/base/tokens/${token}/pools`);
  return (body.data ?? [])
    .map((p) => String(p.attributes?.address ?? '').toLowerCase())
    .filter((a) => /^0x[0-9a-f]{40}$/.test(a))
    .slice(0, CANDIDATES);
}

async function main() {
  const archive = createRecorder(mainnet.rpc.primary);
  const holders = [];
  for (const v of vectors.vectors) {
    const change = v.changes[0];
    const b = BigInt(change.block);
    let kept = 0;
    const list = await candidates(v.address);
    const tried = list.length;
    for (const holder of list) {
      const read = async (sel, block) => {
        const out = await archive.call(v.address, `${sel}${pad(holder)}`, hex(block));
        return out === null ? null : BigInt(out.slice(0, 66));
      };
      const rawBefore = await read(mainnet.selectors.balanceOf, b - 1n);
      const rawAt = await read(mainnet.selectors.balanceOf, b);
      if (!rawBefore || rawBefore !== rawAt) continue;
      const uiBefore = await read(mainnet.selectors.balanceOfUI, b - 1n);
      const uiAt = await read(mainnet.selectors.balanceOfUI, b);
      holders.push({
        symbol: v.symbol, token: v.address, holder, block: change.block, before: change.before, after: change.after,
        raw: rawBefore.toString(), balanceOfUIBefore: String(uiBefore), balanceOfUIAt: String(uiAt),
      });
      if (++kept >= HOLDERS_PER_VECTOR) break;
    }
    if (kept === 0) throw new Error(`${v.symbol} (${tried} candidates): no holder with an unchanged balance around block ${b}`);
  }
  const addrs = vectors.vectors.map((v) => v.address).join(',');
  const priceUrl = `${mainnet.geckoTerminalApi}/networks/base/tokens/multi/${addrs}`;
  const multi = await gecko(priceUrl.slice(mainnet.geckoTerminalApi.length));
  const out = {
    measuredAt: new Date().toISOString(),
    by: 'scripts/spike/record-positions.mjs',
    holders,
    geckoTerminalMulti: { url: priceUrl, ...multi },
    archive: { url: archive.url, calls: archive.calls },
  };
  writeFileSync(join(root, 'evidence/fixtures/positions.json'), `${JSON.stringify(out)}\n`);
  console.log(`holders ${holders.length}, archive calls ${archive.calls.length}, gecko tokens ${out.geckoTerminalMulti.body?.data?.length ?? 0}`);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
