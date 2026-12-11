// Offline checks for the dated thread filler (stats fixtures are written here, never fetched).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildThread, checkThread, splitThread } from './thread.mjs';

const SCRIPT = fileURLToPath(new URL('./thread.mjs', import.meta.url));
const bip = JSON.parse(readFileSync(fileURLToPath(new URL('../../config/bip.json', import.meta.url)), 'utf8'));
const sep = bip.thread.separator;

const template = [
  '1/ Fixture thread opening post.',
  sep,
  '2/ Second post with no numbers.',
  sep,
  '3/ Today: {tokens} tokens read, {notices} notices. Still {holders} holders on chain.\n\nexample.com @buildonbase #StocksMaxxing',
].join('\n');

const stats = (over = {}) => ({ tokensMonitored: 1234, notices: 56, sepolia: { distinctUsers: 0 }, ...over });
const fetchFrom = (body) => async () => body;

test('fills every number from one stats read and keeps blank lines inside a post', async () => {
  const r = await buildThread(template, { fetchJson: fetchFrom(stats()) });
  assert.deepEqual(r.errors, []);
  assert.equal(r.posts.length, 3);
  assert.equal(r.posts[2], '3/ Today: 1,234 tokens read, 56 notices. Still 0 holders on chain.\n\nexample.com @buildonbase #StocksMaxxing');
  assert.equal(r.sources.tokens.value, 1234);
});

test('a missing number stops the thread (not measured)', async () => {
  const body = stats();
  delete body.tokensMonitored;
  const r = await buildThread(template, { fetchJson: fetchFrom(body) });
  assert.equal(r.ready, false);
  assert.ok(r.errors.includes('not measured: tokens'), r.errors.join('; '));
});

test('a zeroOnly number above 0 stops the thread instead of printing a false sentence', async () => {
  const r = await buildThread(template, { fetchJson: fetchFrom(stats({ sepolia: { distinctUsers: 2 } })) });
  assert.equal(r.ready, false);
  assert.match(r.errors.join('; '), /holders is 2/);
});

test('post rules: length per post, tags on the last post, post count', () => {
  const cfg = { rules: bip.rules, thread: bip.thread };
  assert.deepEqual(checkThread(['a', 'b @buildonbase #StocksMaxxing'], cfg), []);
  assert.match(checkThread(['x'.repeat(bip.rules.maxChars + 1), 'b @buildonbase #StocksMaxxing'], cfg).join(), /post 1: too long/);
  assert.match(checkThread(['a', 'b'], cfg).join(), /last post: missing tag @buildonbase/);
  assert.match(checkThread(['a @buildonbase #StocksMaxxing'], cfg).join(), /thread has 1 posts/);
  assert.match(checkThread(Array(bip.thread.maxPosts + 1).fill('a @buildonbase #StocksMaxxing'), cfg).join(), /thread has/);
});

test('splitThread ignores blank lines around separators', () => {
  assert.deepEqual(splitThread(`a\n\n${sep}\n\nb\n\nc\n`, sep), ['a', 'b\n\nc']);
});

test('CLI: rc 0 writes the filled file; rc 1 writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pegang-thread-'));
  try {
    const tpl = join(dir, 't.txt'), good = join(dir, 'good.json'), bad = join(dir, 'bad.json');
    writeFileSync(tpl, template);
    writeFileSync(good, JSON.stringify(stats()));
    const noTokens = stats(); delete noTokens.tokensMonitored;
    writeFileSync(bad, JSON.stringify(noTokens));
    const run = (statsFile, out) => spawnSync(process.execPath, [SCRIPT, '--in', tpl, '--out', out, '--stats-file', statsFile], { encoding: 'utf8' });
    const ok = run(good, join(dir, 'ok.txt'));
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.equal(splitThread(readFileSync(join(dir, 'ok.txt'), 'utf8'), sep).length, 3);
    const fail = run(bad, join(dir, 'fail.txt'));
    assert.equal(fail.status, 1);
    assert.equal(existsSync(join(dir, 'fail.txt')), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
