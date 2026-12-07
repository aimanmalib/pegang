// Offline checks for distribution text (KP25, KP31): reply templates, the community message and the topic match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkText, matchPost, reply, settings, telegram } from './distribution.mjs';
import { xLength } from './daily.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
const cfg = settings();
const { dist, base } = cfg;
// Longest symbol the filter accepts (config), made of wide letters: the worst case for length.
const LONGEST = 'W'.repeat(dist.symbolMaxChars);

test('distribution block has the agreed shape', () => {
  assert.equal(dist.repliesPerDay, 5);
  assert.equal(dist.maxAgeHours, 72);
  assert.ok(dist.replyTemplates.length >= 1 && dist.replyTemplates.length <= 3);
  assert.ok(dist.replyTemplates.filter((t) => !t.needsLive).length >= 2, 'two templates usable before the pass is live');
  assert.ok(dist.excludeAuthors.includes('aimanmalib_'));
  for (const p of ['tokenized stock', 'xStock', 'stock token']) assert.ok(dist.match.phrases.includes(p), p);
  assert.equal(typeof dist.match.symbolsFrom, 'string', 'symbols are read from the engine at run time');
  assert.ok(!('symbols' in dist.match), 'no symbol list in config');
  for (const c of dist.telegram.communities) assert.ok(readJson('config/bip.json').communities[c], c);
});

test('every reply template is within its limit with the longest symbol and passes every check when live', () => {
  for (const t of dist.replyTemplates) {
    const r = reply({ id: t.id, symbol: LONGEST, live: true }, cfg);
    assert.deepEqual(r.errors, [], `${t.id}: ${r.text}`);
    assert.ok(r.length <= dist.maxChars, `${t.id}: ${r.length}`);
  }
  const tg = telegram({ live: true }, cfg);
  assert.deepEqual(tg.errors, []);
  assert.ok(tg.length <= dist.telegram.maxChars);
});

test('a template or message that names the pass or the follow is marked needsLive and held until live', () => {
  const live = /\bpass\b|\bfollow/i;
  for (const t of dist.replyTemplates) {
    if (live.test(t.text)) assert.equal(t.needsLive, true, t.id);
    if (t.needsLive) assert.ok(reply({ id: t.id, symbol: 'NVDAc' }, cfg).errors.includes('needs the live pass or follow flow'));
    else assert.deepEqual(reply({ id: t.id, symbol: 'NVDAc' }, cfg).errors, [], t.id);
  }
  if (live.test(dist.telegram.text)) assert.equal(dist.telegram.needsLive, true);
  assert.ok(telegram({}, cfg).errors.includes('needs the live pass or follow flow'));
});

test('each broken rule is named', () => {
  const ok = 'Pegang reads NVDAc on Base. pegang.sasateguh.com/t/NVDAc';
  const c = (text) => checkText(text, { ...base, maxChars: dist.maxChars });
  assert.deepEqual(c(ok), []);
  assert.ok(c(`${ok} giveaway`).some((e) => e.startsWith('incentive pattern')));
  assert.ok(c(`${ok} whitelist spots`).some((e) => e.startsWith('incentive pattern')));
  assert.ok(c(`${ok} written with Claude Code`).some((e) => e.startsWith('ai mention')));
  assert.ok(c(`${ok} 0x${'a'.repeat(40)}`).includes('full wallet address'));
  assert.ok(c(`${ok} @someone`).includes('handle not allowed: @someone'));
  assert.deepEqual(c(`${ok} @buildonbase`), []);
  assert.ok(c(`${ok} ${'x'.repeat(dist.maxChars)}`).some((e) => e.startsWith('too long')));
  assert.ok(c('The first agent on Base').some((e) => e.startsWith('claim pattern')));
  assert.ok(c('Reads {symbol}').includes('unfilled placeholder'));
  assert.ok(xLength(ok, base.rules) < ok.length, 'links count as X counts them');
});

test('a symbol that is not a plain token symbol is refused; unknown template is held', () => {
  const id = dist.replyTemplates.find((t) => t.needsSymbol && !t.needsLive).id;
  assert.ok(reply({ id, symbol: 'W'.repeat(dist.symbolMaxChars + 1) }, cfg).errors.includes('needs a token symbol'));
  assert.ok(reply({ id, symbol: 'NVDAc https://evil.example' }, cfg).errors.includes('needs a token symbol'));
  assert.ok(reply({ id }, cfg).errors.includes('needs a token symbol'));
  assert.equal(reply({ id: 'nope' }, cfg).ready, false);
});

test('topic match: phrases and whole-word symbols from the engine list', () => {
  assert.equal(matchPost('My tokenized stock bag on Base', cfg).match, true);
  assert.deepEqual(matchPost('watching $NVDAc today', cfg, ['NVDAc', 'AAPLc']), { match: true, by: 'symbol', symbol: 'NVDAc' });
  assert.equal(matchPost('NVDAcx is not a symbol', cfg, ['NVDAc']).match, false);
  assert.equal(matchPost('gm builders', cfg, ['NVDAc']).match, false);
});
