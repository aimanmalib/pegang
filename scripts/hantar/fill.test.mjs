// node --test scripts/hantar/fill.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, fill, html, markedVersion, newest, slotValues, stampOf } from './fill.mjs';

const MD = `# Draft

**Use version S** for traction.

## Live product

https://example.org

## Demo

{demo_post_url}

Guidance for the person pasting.

## Traction, version A (mainnet)

{pass_holders} holders.

## Traction, version S (testnet)

On {audit_date} at block {audit_block}: {distinct_users} wallets,
{agent_notices} agent notices (agent work, not users).

## Limitations, version S

Testnet only.
`;

const audit = { toBlock: '69120528', distinctUsers: 3, notices: 1 };

test('fills the marked version from the audit and leaves unmeasured slots in braces', () => {
  assert.equal(markedVersion(MD), 'S');
  const values = slotValues({ audit, auditAt: '2026-12-08T16:06:00Z', stats: null, bip: { posts: [] } });
  const { fields, missing } = build(MD, values, 'S');
  assert.deepEqual(fields.map((f) => f.title), ['Live product', 'Demo', 'Traction', 'Limitations']);
  const t = fields.find((f) => f.title === 'Traction');
  assert.equal(t.value, 'On 8 December 2026 at block 69120528: 3 wallets, 1 agent notices (agent work, not users).');
  assert.deepEqual(missing, ['demo_post_url']);
  assert.equal(fields.find((f) => f.title === 'Demo').note, 'Guidance for the person pasting.');
});

test('other versions are left out and their slots are not reported', () => {
  const { fields, missing } = build(MD, {}, 'S');
  assert.ok(!fields.some((f) => f.value.includes('pass_holders')));
  assert.ok(!missing.includes('pass_holders'));
});

test('a zero is a measured value, not a missing one', () => {
  const v = slotValues({ audit: { toBlock: 1, distinctUsers: 0, notices: 0 }, auditAt: null, stats: null, bip: {} });
  assert.equal(v.distinct_users, '0');
  assert.equal(v.agent_notices, '0');
  assert.deepEqual(fill('{distinct_users}/{audit_date}', v), { text: '0/{audit_date}', missing: ['audit_date'] });
});

test('only sent posts with a status URL become post_urls, in date order', () => {
  const bip = {
    posts: [
      { status: 'sent', url: 'https://x.com/a/status/2', sentAt: '2026-12-10T13:00:00Z' },
      { status: 'sent', url: null, sentAt: '2026-12-03T13:00:00Z' },
      { status: null, url: 'https://x.com/a/status/9' },
      { status: 'sent', url: 'https://x.com/a/status/1', sentAt: '2026-12-09T13:00:00Z' },
    ],
  };
  assert.equal(slotValues({ bip }).post_urls, 'https://x.com/a/status/1\nhttps://x.com/a/status/2');
  assert.equal(slotValues({ bip: { posts: [] } }).post_urls, undefined);
});

test('newest measurement file by stamped name, and its stamp', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fill-'));
  try {
    for (const n of ['sepolia-audit-20261208-0108.json', 'sepolia-audit-20261208-1606.json', 'stats-20261207-182618.json'])
      writeFileSync(join(dir, n), '{}');
    assert.equal(newest(dir, 'sepolia-audit-'), join(dir, 'sepolia-audit-20261208-1606.json'));
    assert.equal(newest(dir, 'missing-'), null);
    assert.equal(stampOf('sepolia-audit-20261208-1606.json'), '2026-12-08T16:06:00Z');
    assert.equal(stampOf('stats-20261207-182618.json'), '2026-12-07T18:26:18Z');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('page escapes text, copies with execCommand and stores nothing', () => {
  const page = html({ fields: [{ title: 'X', value: '<b>&', note: '', missing: [] }], missing: [], version: 'S', measuredAt: {} });
  assert.match(page, /&lt;b&gt;&amp;/);
  assert.match(page, /execCommand\('copy'\)/);
  assert.doesNotMatch(page, /localStorage|sessionStorage|<script src/);
});

test('the real draft: version S fills every slot but the demo post, and the post fits on X', async () => {
  const md = readFileSync(new URL('../../docs/hantar/BORANG.md', import.meta.url), 'utf8');
  const bip = JSON.parse(readFileSync(new URL('../../config/bip.json', import.meta.url), 'utf8'));
  const { xLength } = await import('../bip/daily.mjs');
  assert.equal(markedVersion(md), 'S');
  const values = slotValues({ audit, auditAt: '2026-12-08T16:06:00Z', stats: { tokensMonitored: 1, notices: 2 }, bip: { posts: [] } });
  const { fields, missing } = build(md, values, 'S');
  assert.deepEqual(missing.filter((k) => k !== 'post_urls'), ['demo_post_url']);
  const post = fields.find((f) => f.title === 'Submission post').value;
  assert.match(post, /@buildonbase #StocksMaxxing/);
  assert.ok(xLength(post, bip.rules) <= 280, `post is ${xLength(post, bip.rules)} on X`);
  for (const f of fields) assert.ok(f.value.length <= 1000, `${f.title} is ${f.value.length}`);
});
