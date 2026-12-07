import { test } from 'node:test';
import assert from 'node:assert/strict';
import { builderSuffix, endsWithSuffix, batches, tokenList, sepoliaConfig } from './deploy-sepolia.mjs';

test('builderSuffix matches the bytes the API publishes in /skill.md (ox Attribution.toDataSuffix)', () => {
  assert.equal(builderSuffix(['bc_odn9ipy6']), '0x62635f6f646e39697079360b0080218021802180218021802180218021');
});

test('builderSuffix encodes length byte, schema 0 and marker', () => {
  const s = builderSuffix(['ab']);
  assert.equal(s, '0x6162' + '02' + '00' + '80218021802180218021802180218021');
});

test('endsWithSuffix is case-insensitive and rejects a missing suffix', () => {
  const s = builderSuffix(['bc_x']);
  assert.ok(endsWithSuffix('0xdeadbeef' + s.slice(2).toUpperCase(), s));
  assert.ok(!endsWithSuffix('0xdeadbeef', s));
});

test('batches keeps order and caps size', () => {
  const t = Array.from({ length: 85 }, (_, i) => `t${i}`);
  const b = batches(t, t.map((x) => x.toUpperCase()), 40);
  assert.deepEqual(b.map((x) => x.tokens.length), [40, 40, 5]);
  assert.equal(b[2].symbols[4], 'T84');
  assert.deepEqual(batches([], [], 40), []);
  assert.throws(() => batches(['a'], [], 40));
});

test('tokenList dedupes by checksummed address and sorts by symbol', () => {
  const a = '0xb2000000000000000000004feb8d277dd14b08bb';
  const b = '0xb200000000000000000000dba9e310296c1066c0';
  const r = tokenList([{ address: b, symbol: 'KLACc' }, { address: a, symbol: 'AALc' }, { address: a.toUpperCase().replace('0X', '0x'), symbol: 'AALc' }]);
  assert.deepEqual(r.symbols, ['AALc', 'KLACc']);
  assert.equal(r.tokens.length, 2);
});

test('sepoliaConfig keeps the input fields and adds deployment fields', () => {
  const c = sepoliaConfig({ chainId: 84532, rpc: 'r' }, { agent: '0xA', pass: '0xP', deployBlock: 7 },
    { attester: '0xT', deployer: '0xD', baseURI: 'u', tokens: [1, 2], noticesOnchainFromId: 171, suffix: '0x00', projectWallets: [{ address: '0xD' }] });
  assert.equal(c.chainId, 84532);
  assert.equal(c.agent, '0xA');
  assert.equal(c.listed, 2);
  assert.equal(c.noticesOnchainFromId, 171);
  assert.deepEqual(c.projectWallets, [{ address: '0xD' }]);
});
