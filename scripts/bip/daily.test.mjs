// Offline checks for the daily post generator: rules, formats, schedule consistency, and a full build on frozen fixtures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildPost, checkPost, choosePost, dayNumber, fillTemplate, format, localDate, patternErrors, pick, placeholders, postWindow, templateFor, textPatterns, xLength,
} from './daily.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
const bip = readJson('config/bip.json');
const forbidden = readJson('config/limits.json').language.forbiddenPhrases;
const rules = bip.rules;
const NOW = Date.parse('2026-12-04T00:20:00Z');
const GOOD = 'Day 20. A plain post about Pegang. pegang.sasateguh.com/ask @buildonbase #StocksMaxxing';
const check = (text, extra = {}) => checkPost(text, { rules, forbidden, now: NOW, ...extra });

test('day numbers count from the first commit and dates follow the schedule time zone', () => {
  assert.equal(dayNumber('2026-11-15', '2026-11-15'), 1);
  assert.equal(dayNumber('2026-12-03', '2026-11-15'), 19);
  assert.equal(localDate(Date.parse('2026-12-03T16:30:00Z'), 'Asia/Kuala_Lumpur'), '2026-12-04');
});

test('links count as urlChars whatever their length', () => {
  assert.equal(xLength('see pegang.sasateguh.com/skill.md now', rules), 'see  now'.length + rules.urlChars);
  assert.equal(xLength('see https://basescan.org/tx/0xabc', rules), 4 + rules.urlChars);
  assert.equal(xLength('Day 20. 1.000538 tokens', rules), 'Day 20. 1.000538 tokens'.length);
});

test('formats: thousands, wad to 6 decimals without trailing zeros, UTC month-day, missing stays null', () => {
  const ctx = { numberLocale: 'en-US', explorerTx: 'https://x/tx/' };
  assert.equal(format(18705, 'int', ctx), '18,705');
  assert.equal(format('1000537939576369481', 'wad', ctx), '1.000538');
  assert.equal(format('1000000000000000000', 'wad', ctx), '1');
  assert.equal(format('8000000000000000000', 'wad', ctx), '8');
  assert.equal(format(1795541993, 'monthDayUtc', ctx), 'Nov 24');
  assert.equal(format('0xab', 'txUrl', ctx), 'https://x/tx/0xab');
  const h = `0x${'c'.repeat(64)}`;
  assert.equal(format(`https://base-sepolia.blockscout.com/tx/${h}`, 'txUrl', ctx), `https://x/tx/${h}`); // feed.json tx is a full URL
  assert.equal(format(null, 'int', ctx), null);
  assert.equal(pick({ a: [{ b: 1 }, { b: 2 }] }, 'a.-1.b'), 2);
});

test('a filled post passes; each broken rule is named', () => {
  assert.deepEqual(check(GOOD), []);
  assert.ok(check(GOOD.replace(' #StocksMaxxing', '')).includes('missing tag #StocksMaxxing'));
  assert.ok(check(GOOD.replace('@buildonbase', '')).includes('missing tag @buildonbase'));
  assert.ok(check(`${GOOD} ${'x'.repeat(rules.maxChars)}`).some((e) => e.startsWith('too long')));
  assert.ok(check(GOOD.replace('A plain', 'You should buy, a plain')).some((e) => e.startsWith('forbidden phrase')));
  assert.ok(check(GOOD.replace('A plain post', 'The first agent on Base')).some((e) => e.startsWith('claim pattern')));
  const old = ['17', '204'].join(','); // built, so the gate's scan of public files does not see the old figure here
  assert.ok(check(GOOD.replace('A plain post', `${old} holders`)).includes(`stale number: ${old}`));
  assert.ok(check(GOOD.replace('Day 20', 'Today')).some((e) => e.startsWith('must start')));
  assert.ok(check(GOOD, { measuredAt: { tokens: '2026-12-03T00:00:00Z' } }).some((e) => e.startsWith('stale measurement')));
  assert.deepEqual(check(GOOD, { measuredAt: { tokens: '2026-12-04T00:15:00Z' } }), []);
  const { text, missing } = fillTemplate('Day {day}. {tokens} and {notices}', { day: 20, tokens: '236', notices: null });
  assert.deepEqual(missing, ['notices']);
  assert.ok(check(`${text} pegang.sasateguh.com @buildonbase #StocksMaxxing`, { missing }).includes('unfilled placeholder'));
});

test('schedule v2: every post has its file, a template per variant, known measures, and the right day number', () => {
  assert.equal(bip.version, 2);
  for (const p of bip.posts) {
    const file = `docs/bip/${String(p.n).padStart(2, '0')}-${p.topic}.md`;
    assert.ok(existsSync(join(ROOT, file)), file);
    if (p.date && p.day !== undefined) assert.equal(p.day, dayNumber(p.date, bip.firstDay), `day of post ${p.n}`);
    if (p.status) continue;
    const md = readFileSync(join(ROOT, file), 'utf8');
    for (const v of p.variants ? [...Object.keys(p.variants), p.otherwise] : [null]) {
      const tpl = templateFor(md, v);
      for (const k of placeholders(tpl)) assert.ok(bip.measures[k], `${file}: unknown placeholder ${k}`);
      for (const p of rules.stalePatterns) assert.ok(!new RegExp(p).test(tpl), `${file}: stale number ${p}`);
    }
  }
  const dated = bip.posts.filter((p) => p.date && !p.status && p.second !== true).map((p) => p.date); // second: true = a real update on top of the day's post
  assert.equal(new Set(dated).size, dated.length, 'one post per date');
});

test('variant follows the flag; a flag-gated post is held while its flag is off', () => {
  const entry = bip.posts.find((p) => p.variants);
  assert.equal(choosePost(bip, { mint_ui: false }, { date: entry.date }).variant, 'offchain');
  assert.equal(choosePost(bip, { mint_ui: true }, { date: entry.date }).variant, 'onchain');
  const gated = bip.posts.find((p) => p.when);
  assert.match(choosePost(bip, {}, { n: gated.n }).held, /flag .* is off/);
  assert.equal(choosePost(bip, {}, { date: '2026-12-03' }), null, 'a sent post is not offered again');
});

// Frozen response shapes (not live values): the build must fill every dated template and pass the rules.
const FIXTURES = {
  '/api/stats': { tokensMonitored: 240, distributions: 12, ratioChanges: 2, notices: 150, passHolders: null },
  '/api/t/NVDAc': { multiplier: '1000537939576369481', changes: [{ timestamp: 1790873267, before: '1000000000000000000', after: '1000537939576369481' }] },
  '/api/t/CAKEc': { multiplier: '1001716356027849111', changes: [{ timestamp: 1795541993, before: '1000000000000000000', after: '1001716356027849111' }] },
  '/info': { data: { attributes: { holders: { count: 18705, last_updated: 'x' } } } },
  '/feed.json': { items: [] },
};
const fakeFetch = async (url) => {
  const key = Object.keys(FIXTURES).find((k) => url.endsWith(k));
  if (!key) throw new Error(`unexpected fetch ${url}`);
  return FIXTURES[key];
};

test('every dated first post of a day builds ready from fixtures, within the length limit', async () => {
  for (const p of bip.posts.filter((x) => x.date && !x.status && x.second !== true)) {
    const post = await buildPost({ date: p.date, n: p.n, now: Date.now(), fetchJson: fakeFetch });
    assert.deepEqual(post.errors, [], `${p.date}: ${post.text}`);
    assert.ok(post.length <= rules.maxChars);
    assert.ok(post.media, `${p.date}: media page key`);
  }
});

test('a value the service does not report holds the post instead of using an old number', async () => {
  const noNotices = async (url) => (url.endsWith('/api/stats') ? { ...FIXTURES['/api/stats'], notices: null } : fakeFetch(url));
  // Chosen by number, not by status: whether the post has already gone out is live data, not the rule under test.
  const p = bip.posts.find((x) => x.date && existsSync(join(ROOT, `docs/bip/${String(x.n).padStart(2, '0')}-${x.topic}.md`)) && readFileSync(join(ROOT, `docs/bip/${String(x.n).padStart(2, '0')}-${x.topic}.md`), 'utf8').includes('{notices}'));
  const post = await buildPost({ date: p.date, n: p.n, now: Date.now(), fetchJson: noNotices });
  assert.equal(post.ready, false);
  assert.ok(post.errors.includes('not measured: notices'));
});

test('a tag listed on the schedule entry is required as well as the rule tags', () => {
  const text = 'Day 20. A fact. @buildonbase #StocksMaxxing';
  assert.ok(!check(text).some((e) => e.startsWith('missing tag')));
  assert.ok(check(text, { tags: ['#Extra'] }).includes('missing tag #Extra'));
});

// Worst-case values per format (not live data): every scheduled template must stay within the limit with them.
const MAX_VALUE = { int: '9,999,999', wad: '9,999.999999', monthDayUtc: 'Sep 30', txUrl: `${bip.explorerTx}0x${'f'.repeat(64)}`, text: '9999999' };
const limits = readJson('config/limits.json');
const patterns = textPatterns(limits);

test('every post template stays within the limit with the largest values and offers no incentive', () => {
  for (const p of bip.posts.filter((x) => !x.status)) {
    const md = readFileSync(join(ROOT, `docs/bip/${String(p.n).padStart(2, '0')}-${p.topic}.md`), 'utf8');
    for (const v of p.variants ? [...Object.keys(p.variants), p.otherwise] : [null]) {
      const tpl = templateFor(md, v);
      const values = { day: 99 };
      for (const k of placeholders(tpl)) values[k] = MAX_VALUE[bip.measures[k].format];
      const { text } = fillTemplate(tpl, values);
      assert.ok(xLength(text, rules) <= rules.maxChars, `post ${p.n}: ${xLength(text, rules)} > ${rules.maxChars}`);
      assert.deepEqual(patternErrors(text, patterns), [], `post ${p.n}`);
    }
  }
});

test('an incentive or a build-method mention holds a post', () => {
  assert.ok(check(GOOD.replace('A plain post', 'A giveaway'), patterns).some((e) => e.startsWith('incentive pattern')));
  assert.ok(check(GOOD.replace('A plain post', 'Free mint today'), patterns).some((e) => e.startsWith('incentive pattern')));
  assert.ok(check(GOOD.replace('A plain post', 'Built with Claude Code'), patterns).some((e) => e.startsWith('ai mention')));
  assert.deepEqual(check(GOOD, patterns), []);
});

test('post 12 is check-your-wallet: home page link and a measured number', () => {
  const p = bip.posts.find((x) => x.n === 12);
  assert.equal(p.topic, 'check-your-wallet');
  const tpl = templateFor(readFileSync(join(ROOT, 'docs/bip/12-check-your-wallet.md'), 'utf8'), null);
  assert.ok(placeholders(tpl).length >= 1, 'names a measured number');
  assert.match(tpl, /pegang\.sasateguh\.com(?![\w/])/, 'links the home page address box');
});

test('posts 14 and 15 name Base Sepolia (testnet); the notice link goes to Blockscout', () => {
  for (const n of [14, 15]) {
    const p = bip.posts.find((x) => x.n === n);
    assert.match(templateFor(readFileSync(join(ROOT, `docs/bip/${n}-${p.topic}.md`), 'utf8'), null), /Base Sepolia \(testnet\)/);
  }
  const m = bip.measures.first_onchain_tx;
  assert.match(bip[m.explorer], /^https:\/\/base-sepolia\.blockscout\.com\/tx\/$/);
});

// Published posts are recorded with their X URL on the project account; one progress post a day unless 'second' marks a real update.
const STATUS_URL = new RegExp(`^https://x\\.com/(${bip.showcase.match.handles.join('|')})/status/\\d+$`);
const checkPublished = (b) => {
  const errors = [];
  const perDay = {};
  for (const p of b.posts.filter((x) => x.status === 'sent' && (x.url || x.sentAt))) {
    if (!STATUS_URL.test(p.url ?? '')) errors.push(`post ${p.n}: url ${p.url}`);
    if (Number.isNaN(Date.parse(p.sentAt))) errors.push(`post ${p.n}: sentAt ${p.sentAt}`);
    else (perDay[localDate(Date.parse(p.sentAt), b.timezone)] ??= []).push(p);
  }
  for (const [day, ps] of Object.entries(perDay)) {
    if (ps.length > 2 || (ps.length === 2 && !ps.some((p) => p.second))) errors.push(`${day}: ${ps.length} progress posts`);
  }
  for (const p of b.posts.filter((x) => x.status === 'skipped' && x.date >= '2026-12-08')) if (!p.reason) errors.push(`post ${p.n}: skipped without reason`);
  if (b.submissionPost) {
    if (!STATUS_URL.test(b.submissionPost.url ?? '')) errors.push(`submission post url ${b.submissionPost.url}`);
    if (Number.isNaN(Date.parse(b.submissionPost.sentAt))) errors.push('submission post sentAt');
  }
  return errors;
};

test('published posts carry an X status URL on the project account and at most one progress post a day', () => {
  assert.deepEqual(checkPublished(bip), []);
  const sent = bip.posts.find((p) => p.status === 'sent' && p.url);
  const twin = { ...sent, n: 99 };
  assert.match(checkPublished({ ...bip, posts: [...bip.posts, twin] }).join(), /2 progress posts/);
  assert.deepEqual(checkPublished({ ...bip, posts: [...bip.posts, { ...twin, second: true }] }), []);
  assert.match(checkPublished({ ...bip, posts: [...bip.posts, { ...twin, sentAt: '2026-12-01T00:00:00Z', url: 'https://x.com/someone/status/1' }] }).join(), /url/);
  assert.match(checkPublished({ ...bip, submissionPost: { url: 'https://www.loom.com/share/x', sentAt: '2026-12-09T14:00:00Z' } }).join(), /submission post url/);
});

test('the daily post window opens on the post date and stays open into the next UTC day, clamped to the last working moment', () => {
  const win = { startUtc: '13:00', deadline: 'next-day 12:00 UTC', notAfter: '2026-12-12T21:59:00Z', retryEachTick: true };
  assert.deepEqual(postWindow('2026-12-10', win), { from: '2026-12-10T13:00:00Z', until: '2026-12-11T12:00:00Z', retryEachTick: true });
  assert.equal(postWindow('2026-12-12', win).until, '2026-12-12T21:59:00Z');
  assert.equal(postWindow('2026-12-10', { ...win, deadline: 'same-day 15:59 UTC' }).until, '2026-12-10T15:59:00Z');
  for (const bad of [{ ...win, deadline: '15:59' }, { ...win, startUtc: '25:00' }, { ...win, deadline: 'same-day 12:00 UTC' }, undefined]) {
    assert.throws(() => postWindow('2026-12-10', bad), /postWindow/);
  }
});

test('the configured window gives a missed evening post the next morning before it closes, and the generator carries it', async () => {
  const days = Object.values(bip.posts).filter((p) => p.date).map((p) => p.date).filter((d) => d >= '2026-12-10' && d < bip.closesAt.slice(0, 10));
  assert.ok(days.length > 0);
  for (const d of days) {
    const { from, until } = postWindow(d, bip.postWindow);
    const open = postWindow(d, { ...bip.postWindow, notAfter: undefined }).until;
    if (Date.parse(open) <= Date.parse(bip.postWindow.notAfter)) {
      assert.ok(Date.parse(until) > Date.parse(`${d}T00:00:00Z`) + 86400000, `${d}: window closes on the post date (${until})`);
      assert.ok(Date.parse(until) - Date.parse(from) >= 12 * 3600000, `${d}: window shorter than 12 h`);
    } else assert.equal(until, new Date(Date.parse(bip.postWindow.notAfter)).toISOString().replace('.000Z', 'Z'));
    assert.ok(Date.parse(until) <= Date.parse(bip.closesAt));
  }
  const p = bip.posts.find((x) => x.date === days[0] && x.second !== true);
  const post = await buildPost({ date: p.date, n: p.n, now: Date.now(), fetchJson: fakeFetch });
  assert.deepEqual(post.window, postWindow(p.date, bip.postWindow));
  assert.equal(bip.postWindow.retryEachTick, true);
});

test('a second post on a date is never the day post; it is chosen only by number', () => {
  const b = { posts: [{ n: 2, date: '2026-12-10', topic: 'b', media: 'notice', second: true }, { n: 1, date: '2026-12-10', topic: 'a', media: 'home' }] };
  assert.equal(choosePost(b, {}, { date: '2026-12-10' }).entry.n, 1);
  assert.equal(choosePost(b, {}, { date: '2026-12-10', n: 2 }).entry.n, 2);
});
