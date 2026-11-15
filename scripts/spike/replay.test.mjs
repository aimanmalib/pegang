// Offline replay: the recorded archive answers must reproduce every vector block by bisection.
// Run: node --test scripts/spike/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { firstTrue } from './bisect.mjs';
import { hex } from './rpc.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const vectors = JSON.parse(readFileSync(join(root, 'evidence', 'vectors.json'), 'utf8'));
const fixture = JSON.parse(readFileSync(join(root, 'evidence', 'fixtures', 'rpc-spike.json'), 'utf8'));
const selector = JSON.parse(readFileSync(join(root, 'config', 'mainnet.json'), 'utf8')).selectors.multiplier;

const answers = new Map();
for (const c of fixture.archive.calls) {
  if (c.method !== 'eth_call') continue;
  const [{ to, data }, block] = c.params;
  answers.set(`${to.toLowerCase()}|${data}|${block}`, c.error || !c.result || c.result === '0x' ? null : BigInt(c.result));
}

function multiplierAt(token, block) {
  const key = `${token.toLowerCase()}|${selector}|${hex(block)}`;
  if (!answers.has(key)) throw new Error(`not recorded: ${key}`);
  const v = answers.get(key);
  return v === 0n ? null : v;
}

const latest = BigInt(vectors.latestBlock);

test('three vectors are recorded', () => {
  assert.equal(vectors.vectors.length, 3);
  assert.equal(vectors.chainId, 8453);
});

for (const v of vectors.vectors) {
  test(`${v.symbol}: first block and change block replay exactly`, async () => {
    const created = await firstTrue(0n, latest, async (b) => multiplierAt(v.address, b) !== null);
    assert.equal(created.block, BigInt(v.firstBlock));
    const initial = BigInt(v.initialMultiplier);
    const first = await firstTrue(created.block, latest, async (b) => multiplierAt(v.address, b) !== initial);
    assert.equal(first.block, BigInt(v.changes[0].block));
    assert.equal(multiplierAt(v.address, first.block - 1n), BigInt(v.changes[0].before));
    assert.equal(multiplierAt(v.address, first.block), BigInt(v.changes[0].after));
  });
}

test('sabotage: a changed recorded value moves the vector', async () => {
  const v = vectors.vectors[0];
  const initial = BigInt(v.initialMultiplier);
  const target = BigInt(v.changes[0].block);
  const created = BigInt(v.firstBlock);
  const tampered = async (b) => (b === target ? initial : multiplierAt(v.address, b)) !== initial;
  const found = await firstTrue(created, latest, async (b) => {
    try { return await tampered(b); } catch { return true; }
  });
  assert.notEqual(found.block, target);
});
