// Offline checks for distribution text (KP25, KP31): reply templates, the community message and the topic match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkText, loggedAuthors, matchPost, reply, selectReplies, settings, telegram, telegramOthers } from './distribution.mjs';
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
  assert.deepEqual([...dist.match.phrases].sort(), ['dividend', 'multiplier'], 'KP31: only multiplier or dividend as phrases');
  assert.deepEqual([...dist.match.eligibleSymbols].sort(), ['NVDAc', 'SNDKc'], 'KP31 names NVDAc and SNDKc');
  assert.equal(typeof dist.match.symbolsFrom, 'string', 'symbols are read from the engine at run time');
  assert.ok(!('symbols' in dist.match), 'no monitored symbol list in config; eligibleSymbols only narrows it');
  for (const c of dist.telegram.communities) assert.ok(readJson('config/bip.json').communities[c], c);
  // J2e: every community is a Telegram invite link read from the Quest page; names are plain keys.
  for (const [name, url] of Object.entries(readJson('config/bip.json').communities)) {
    if (name.startsWith('$')) continue;
    assert.match(name, /^[a-z0-9]+$/, name);
    assert.match(url, /^https:\/\/t\.me\/\+[\w-]+$/, name);
  }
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

test('J5d T8: the builder reply names the event, links the home page, asks for nothing and stays in the daily reply quota', () => {
  const t = dist.replyTemplates.find((x) => x.id === 'builder');
  assert.ok(t, 'builder template present');
  assert.equal(t.needsSymbol, false);
  assert.ok(!t.needsLive, 'usable before the pass is live');
  for (const old of dist.retiredTemplates ?? []) {
    assert.ok(!dist.replyTemplates.some((x) => x.id === old.id), `${old.id} is retired, not in use`);
    assert.equal(reply({ id: old.id }, cfg).ready, false, 'a retired template is never filled');
  }
  const r = reply({ id: 'builder' }, cfg);
  assert.deepEqual(r.errors, [], r.text);
  assert.ok(r.length <= dist.maxChars, String(r.length));
  assert.match(r.text, /Stocks Maxxing/);
  assert.match(r.text, /pegang\.sasateguh\.com/);
  assert.doesNotMatch(r.text, /\b(like|retweet|repost|vote|follow me|reward|airdrop|giveaway)\b/i);
  // Same quota: five posts in a day still give five replies, whatever template each one gets.
  const now = '2026-12-12T10:00:00Z';
  const posts = Array.from({ length: 8 }, (_, i) => ({ url: `https://x.com/u${i}/status/${100 + i}`, pengarang: `U @u${i}`, masa: '2026-12-12T09:00:00Z', teks: 'the dividend multiplier changed' }));
  const { picked } = selectReplies(posts, { now, symbols: [] }, cfg);
  assert.equal(picked.length, dist.repliesPerDay);
  assert.ok(picked.every((p) => p.template === 'builder'), 'phrase-only posts get the builder reply');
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

test('topic match (KP31): NVDAc or SNDKc when monitored, or multiplier or dividend; general tokenized stock talk is off topic', () => {
  for (const t of ['My tokenized stock bag on Base', 'my tokenized stock list', 'xStock and stock token board', 'called the open for 13 tokenized stocks'])
    assert.equal(matchPost(t, cfg, ['NVDAc', 'AAPLc']).match, false, t);
  assert.deepEqual(matchPost('the multiplier moved', cfg), { match: true, by: 'phrase', phrase: 'multiplier' });
  assert.equal(matchPost('Dividends on tokenized stocks', cfg).phrase, 'dividend');
  assert.deepEqual(matchPost('watching $NVDAc today', cfg, ['NVDAc', 'AAPLc']), { match: true, by: 'symbol', symbol: 'NVDAc' });
  assert.deepEqual(matchPost('AAPLc then SNDKc', cfg, ['AAPLc', 'SNDKc']), { match: true, by: 'symbol', symbol: 'SNDKc' }, 'AAPLc is not eligible');
  assert.equal(matchPost('AAPLc +0.2% vs NAV', cfg, ['AAPLc']).match, false, 'a monitored but not eligible symbol alone');
  assert.equal(matchPost('SNDKc note', cfg, ['NVDAc']).match, false, 'eligible but not monitored');
  assert.equal(matchPost('NVDAcx is not a symbol', cfg, ['NVDAc']).match, false);
  assert.equal(matchPost('gm builders', cfg, ['NVDAc']).match, false);
});

// Selection from one candidate file (TM5). Fixture posts are made up here; real candidate files stay out of the repo.
const NOW = '2026-12-09T00:00:00Z';
const post = (handle, teks, hoursAgo, id = String(1000 + Math.round(hoursAgo * 10))) => ({
  url: `https://x.com/${handle}/status/${id}`, pengarang: `Name ${handle} @${handle}`, teks,
  masa: new Date(Date.parse(NOW) - hoursAgo * 3600e3).toISOString(),
});
const SYMBOLS = ['AAPLc', 'NVDAc', 'SNDKc'];

test('selection: on topic, newest first, one per author, within age, never excluded or seen authors', () => {
  const c = [
    post('alpha', 'Gap today: NVDAc +0.2% vs NAV', 1),
    post('alpha', 'SNDKc again', 2),
    post('beta', 'my tokenized stock list', 3),
    post('theta', 'the multiplier on these tokens', 3.5),
    post('gamma', 'gm builders', 4),
    post('delta', 'SNDKc multiplier note', 100),
    post('aimanmalib_', 'NVDAc', 1.5),
    post('seen1', 'NVDAc', 5),
    post('eps', 'Leveraged longs on SNDKc', 6),
    post('zeta', 'NVDAc airdrop soon', 7),
  ];
  const { picked, skipped } = selectReplies(c, { now: NOW, symbols: SYMBOLS, seenAuthors: ['Seen1'], live: true }, cfg);
  assert.deepEqual(picked.map((p) => p.author), ['alpha', 'theta']);
  assert.equal(picked[0].symbol, 'NVDAc');
  assert.match(picked[0].text, /\/t\/NVDAc\b|pegang\.sasateguh\.com$/);
  assert.equal(dist.replyTemplates.find((t) => t.id === picked[1].template).needsSymbol, false, 'a phrase-only post gets a template without a symbol');
  assert.equal(picked[1].symbol, null);
  const why = Object.fromEntries(skipped.map((s) => [s.url.split('/')[3] + s.url.slice(-4), s.reason]));
  assert.ok(Object.values(why).includes('author already has a reply'));
  assert.ok(Object.values(why).includes('off topic'));
  assert.equal(skipped.find((s) => s.url.includes('/beta/')).reason, 'off topic', 'general tokenized stock talk is not picked');
  assert.ok(Object.values(why).includes('older than maxAgeHours'));
  assert.ok(Object.values(why).includes('excluded author'));
  assert.ok(Object.values(why).some((r) => r.startsWith('excluded topic')), 'trading talk');
  assert.ok(Object.values(why).filter((r) => r.startsWith('excluded topic')).length >= 2, 'incentive talk too');
  for (const p of picked) assert.deepEqual(reply({ id: p.template, symbol: p.symbol ?? undefined, live: true }, cfg).text, p.text);
});

test('selection: earliest monitored symbol is linked, the daily limit holds and needsLive waits for live', () => {
  const many = Array.from({ length: dist.repliesPerDay + 3 }, (_, i) => post(`u${i}`, `AAPLc then SNDKc then NVDAc ${i}`, i + 1));
  const live = selectReplies(many, { now: NOW, symbols: SYMBOLS, live: true }, cfg);
  assert.equal(live.picked.length, dist.repliesPerDay);
  assert.ok(live.picked.every((p) => p.symbol === null || p.symbol === 'SNDKc'), 'earliest eligible symbol, AAPLc skipped');
  assert.ok(live.skipped.some((s) => s.reason === 'daily limit reached'));
  assert.ok(live.picked.some((p) => dist.replyTemplates.find((t) => t.id === p.template).needsLive), 'templates rotate');
  const held = selectReplies(many, { now: NOW, symbols: SYMBOLS, live: false }, cfg);
  assert.ok(held.picked.every((p) => !dist.replyTemplates.find((t) => t.id === p.template).needsLive));
});

test('selection: a url that is not the author status page, or a future or missing time, is refused', () => {
  const bad = [
    { ...post('alpha', 'NVDAc', 1), url: 'https://x.com/other/status/1' },
    { ...post('beta', 'NVDAc', 1), url: 'https://evil.example/beta/status/1' },
    { ...post('gamma', 'NVDAc', 1), masa: 'yesterday' },
    post('delta', 'NVDAc', -2),
  ];
  const { picked, skipped } = selectReplies(bad, { now: NOW, symbols: SYMBOLS, live: true }, cfg);
  assert.equal(picked.length, 0);
  assert.deepEqual(skipped.map((s) => s.reason).sort(), ['author does not match the url', 'no valid time', 'no valid time', 'not an x.com status url']);
});

test('distribution log: entries have a known kind; telegram goes once per community; replies never repeat an author', () => {
  const log = readJson('docs/bip/log.json');
  const kinds = new Set(['reply', 'telegram', 'telegram-others', 'showcase', 'showcase-roundup', 'skipped']);
  for (const e of log.entries) assert.ok(kinds.has(e.kind), e.kind);
  const tg = log.entries.filter((e) => e.kind === 'telegram');
  assert.equal(new Set(tg.map((e) => e.community)).size, tg.length, 'one message per community');
  for (const e of tg) assert.ok(readJson('config/bip.json').communities[e.community], e.community);
  // J2e: a channel left out (no account, no login, rules forbid project posts) is logged once with its reason, never also sent to.
  const skipped = log.entries.filter((e) => e.kind === 'skipped');
  for (const e of skipped) {
    assert.ok(typeof e.channel === 'string' && e.channel, 'skipped entry names its channel');
    assert.ok(typeof e.reason === 'string' && e.reason.length >= 10, `${e.channel}: reason`);
    assert.ok(!Number.isNaN(Date.parse(e.at)), `${e.channel}: at`);
  }
  assert.equal(new Set(skipped.map((e) => e.channel)).size, skipped.length, 'one skipped entry per channel');
  for (const e of tg) assert.ok(!skipped.some((x) => x.channel === `telegram:${e.community}`), `${e.community} both sent and skipped`);
  const authors = loggedAuthors(log).map((a) => a.toLowerCase());
  assert.equal(new Set(authors).size, authors.length);
  const cfg = readJson('config/bip.json');
  const ours = cfg.showcase.match.handles.map((h) => h.toLowerCase());
  // Replies already sent may name a template retired since (kept with its text in distribution.retiredTemplates).
  const templates = new Set([...cfg.distribution.replyTemplates, ...(cfg.distribution.retiredTemplates ?? [])].map((t) => t.id));
  const perDay = {};
  for (const e of log.entries.filter((x) => x.kind === 'reply')) {
    const target = e.target.match(/^https:\/\/x\.com\/(\w+)\/status\/\d+$/);
    assert.ok(target, e.target);
    assert.equal(target[1].toLowerCase(), e.author.toLowerCase(), 'target status belongs to the logged author');
    const url = e.url.match(/^https:\/\/x\.com\/(\w+)\/status\/\d+$/);
    assert.ok(url && ours.includes(url[1].toLowerCase()), `reply url is on the project account: ${e.url}`);
    assert.ok(templates.has(e.template), e.template);
    assert.ok(!Number.isNaN(Date.parse(e.sentAt)), e.sentAt);
    const day = e.sentAt.slice(0, 10);
    perDay[day] = (perDay[day] ?? 0) + 1;
  }
  for (const [day, n] of Object.entries(perDay)) assert.ok(n <= cfg.distribution.repliesPerDay, `${day}: ${n} replies`);
  const sc = log.entries.filter((e) => e.kind === 'showcase');
  assert.ok(sc.length <= 1, 'one Showcase message in the Quest');
  // The submission post can be replaced (J6b: video v4); a Showcase reply sent earlier stays under the post that was current then.
  const submissionPosts = [cfg.submissionPost, ...(cfg.submissionPost.earlier ?? [])];
  for (const e of sc) {
    const under = submissionPosts.find((p) => p.url === e.target);
    assert.ok(under, `Showcase reply sits under one of our submission posts: ${e.target}`);
    assert.ok(Date.parse(e.sentAt) >= Date.parse(under.sentAt), 'Showcase reply comes after the post it answers');
    const url = e.url.match(/^https:\/\/x\.com\/(\w+)\/status\/\d+$/);
    assert.ok(url && ours.includes(url[1].toLowerCase()), `showcase url is on the project account: ${e.url}`);
    assert.ok(!Number.isNaN(Date.parse(e.sentAt)), e.sentAt);
  }
  // J7e (ADR 0075): one reply naming the three entries, under a post written by @buildonbase itself; kept apart from `showcase`.
  const roundup = log.entries.filter((e) => e.kind === 'showcase-roundup');
  assert.ok(roundup.length <= 1, 'one roundup reply in the Quest');
  for (const e of roundup) {
    assert.match(e.target, /^https:\/\/x\.com\/buildonbase\/status\/\d+$/i, 'roundup answers a post by @buildonbase');
    const url = e.url.match(/^https:\/\/x\.com\/(\w+)\/status\/\d+$/);
    assert.ok(url && ours.includes(url[1].toLowerCase()), `roundup url is on the project account: ${e.url}`);
    assert.ok(!Number.isNaN(Date.parse(e.sentAt)), e.sentAt);
    assert.ok(Array.isArray(e.projects) && e.projects.includes('Pegang'), 'roundup names Pegang');
  }
  assert.ok(!/0x[0-9a-fA-F]{40}/.test(JSON.stringify(log)), 'no wallet addresses');
});

// J4h: the combined Sampul + Sharefeed message. Text rules from config; eligibility from a frozen log fixture.
const withOthers = (patch) => ({ ...cfg, dist: { ...dist, telegramOthers: { ...dist.telegramOthers, ...patch } } });
const OTHERS_LOG = { entries: [
  { kind: 'telegram', community: 'bankr', messageId: 1, sentAt: '2026-12-08T16:35:35Z' },
  { kind: 'telegram', community: 'basestonk', messageId: 2, sentAt: '2026-12-09T16:37:21Z' },
  { kind: 'telegram', community: 'feelcash', messageId: 3, sentAt: '2026-12-08T10:00:00Z' },
  { kind: 'telegram-others', community: 'feelcash', messageId: 4, sentAt: '2026-12-09T12:00:00Z' },
  { kind: 'telegram', community: 'hydrex', messageId: 5, sentAt: '2026-12-08T10:00:00Z' },
  { kind: 'skipped', channel: 'telegram2:hydrex', reason: 'rules forbid project links', at: '2026-12-09T12:00:00Z' },
] };

test('J4h message: passes every text check, names both sites and testnet only, never Pegang; held until the plan allows it', () => {
  const open = withOthers({ secondMessageAllowed: true });
  assert.deepEqual(telegramOthers({ log: OTHERS_LOG }, open).errors, []);
  assert.ok(dist.telegramOthers.text.length <= dist.telegramOthers.maxChars);
  const held = telegramOthers({ log: OTHERS_LOG }, withOthers({ secondMessageAllowed: false }));
  assert.equal(held.ready, false);
  assert.ok(held.errors.includes('second message per community not allowed by the plan'));
  const t = dist.telegramOthers.text;
  const bad = (text) => telegramOthers({ log: OTHERS_LOG }, withOthers({ secondMessageAllowed: true, text })).errors;
  assert.ok(bad(`${t} Airdrop for early users.`).some((e) => e.startsWith('incentive')), 'airdrop is refused');
  assert.ok(bad(t.replace('testnet only', 'testnet')).includes('missing: testnet only'));
  assert.ok(bad(t.replace('sharefeed.sasateguh.com', 'the site')).includes('missing: sharefeed.sasateguh.com'));
  assert.ok(bad(`${t} pegang.sasateguh.com`).includes('must not name: pegang.sasateguh.com'));
  assert.ok(bad(`${t} DM me @someone`).includes('handle not allowed: @someone'));
  assert.ok(bad(`${t} Our token launch is next week.`).includes('must not name: launch'), 'no token launch (BaseStonk moderator, #6992)');
  assert.ok(bad(`${t} See feel.cash too.`).includes('must not name: feel.cash'));
});

test('J4h config: the plan exception is on and the shipped text is ready', () => {
  assert.equal(dist.telegramOthers.secondMessageAllowed, true);
  assert.equal(telegramOthers({ log: OTHERS_LOG }).ready, true);
  assert.ok(dist.telegramOthers.minHoursAfter >= 24);
});

test('J4h eligibility: Pegang message logged and old enough, no second message yet, not skipped', () => {
  const open = withOthers({ secondMessageAllowed: true });
  assert.deepEqual(telegramOthers({ now: '2026-12-10T02:30:00Z', log: OTHERS_LOG }, open).eligible, ['bankr']);
  assert.deepEqual(telegramOthers({ now: '2026-12-10T16:40:00Z', log: OTHERS_LOG }, open).eligible, ['bankr', 'basestonk']);
  assert.deepEqual(telegramOthers({ now: '2026-12-08T20:00:00Z', log: OTHERS_LOG }, open).eligible, []);
});
