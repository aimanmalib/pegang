// node --test scripts/hantar/fill.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, fill, html, newest, ownerValues, pasteValue, sections, slotValues, stampOf, tickedStocks, xCheck } from './fill.mjs';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
const json = (rel) => JSON.parse(read(rel));
const FORM = json('tests/fixtures/borang-medan.json');
const REAL = read('docs/hantar/BORANG.md');
const SUBMISSION = json('config/submission.json');

/** Problems of a draft against the form fixture: a section per field, in form order, radio values among the options. */
function formProblems(md, form) {
  const problems = [];
  const secs = sections(md);
  const titles = secs.map(([t]) => t).filter((t) => t !== 'Submission post');
  const want = form.fields.map((f) => f.section);
  if (JSON.stringify(titles) !== JSON.stringify(want)) problems.push(`sections ${titles.join(' | ')} != form ${want.join(' | ')}`);
  const body = new Map(secs);
  for (const f of form.fields) {
    if (!body.has(f.section)) continue;
    const { value } = pasteValue(body.get(f.section));
    if (f.required && (!value || value === '(empty)')) problems.push(`${f.section}: required field is empty`);
    if (f.type === 'radio' && !f.options.includes(value)) problems.push(`${f.section}: "${value}" is not a form option`);
  }
  return problems;
}

const audit = { toBlock: '69120528', distinctUsers: 3, notices: 1, passes: 2, followers: 4 };
const stats = {
  tokensMonitored: 236,
  notices: 171,
  distributions: 13,
  ratioChanges: 2,
  usage7d: { wallet_lookups: 5, v1_calls_program: 0, mcp_calls: 1 },
  symbols: ['AAPLc', 'NVDAc', 'SNDKc', 'SPCXc'],
};
const bip = {
  posts: [
    { status: 'sent', url: 'https://x.com/a/status/2', sentAt: '2026-12-10T13:00:00Z' },
    { status: 'sent', url: null, sentAt: '2026-12-03T13:00:00Z' },
    { status: null, url: 'https://x.com/a/status/9' },
    { status: 'sent', url: 'https://x.com/a/status/1', sentAt: '2026-12-09T13:00:00Z' },
    { status: 'sent', url: 'https://x.com/a/status/3', sentAt: '2026-12-11T13:00:00Z' },
    { status: 'sent', url: 'https://x.com/a/status/4', sentAt: '2026-12-12T13:00:00Z' },
  ],
  submissionPost: { url: 'https://x.com/a/status/77', sentAt: '2026-12-09T14:00:00Z' },
};
const owner = { legal_name: 'Test Person', telegram_handle: '@test' };

test('the draft has one section per form field, in form order, and every radio value is a form option', () => {
  assert.equal(FORM.fields.length, 25);
  assert.deepEqual(formProblems(REAL, FORM), []);
});

test('sabotage: dropping one field or giving a radio a value the form lacks is caught', () => {
  const dropped = REAL.replace(/^## Builder Code\n\nbc_odn9ipy6\n\n/m, '');
  assert.notEqual(dropped, REAL);
  assert.ok(formProblems(dropped, FORM).some((p) => p.startsWith('sections')));
  const wrong = REAL.replace(/^## Final Partner\n\nBankr\n/m, '## Final Partner\n\nBankrBot\n');
  assert.ok(formProblems(wrong, FORM).some((p) => p.includes('not a form option')));
});

test('the real draft: fixed answers, contract addresses from config, no old version or project ID wording', () => {
  const body = new Map(sections(REAL));
  const v = (s) => pasteValue(body.get(s)).value;
  assert.equal(v('Final Partner'), 'Bankr');
  assert.equal(v('Primary Base track'), 'Agentic Stock Finance');
  assert.equal(v('Entry type'), 'Build New');
  assert.equal(v('Deployment status'), 'Base Sepolia Testnet (not judged less favorably)');
  assert.equal(v('Builder Code'), json('config/mainnet.json').builderCode.code);
  const sep = json('config/sepolia.json');
  assert.ok(v('Contract addresses on Base').includes(sep.agent) && v('Contract addresses on Base').includes(sep.pass));
  assert.match(v('Contract addresses on Base'), /Not deployed on Base mainnet\.$/);
  assert.equal(v('Token launch date'), '(empty)');
  assert.doesNotMatch(REAL, /Project ID|version [ABS]\b|Use version/i);
  for (const s of ['Legal name', 'Telegram handle']) assert.match(v(s), /^\{[a-z_]+\}$/, `${s} is a slot, never a stored value`);
});

test('with every measurement and the owner values present, nothing is missing and the post fits on X', () => {
  const rules = json('config/bip.json').rules;
  const values = slotValues({ audit, auditAt: '2026-12-08T16:06:00Z', stats, bip, submission: SUBMISSION, owner });
  const { fields, missing } = build(REAL, values, rules);
  assert.deepEqual(missing, []);
  const by = Object.fromEntries(fields.map((f) => [f.title, f]));
  assert.equal(by['Legal name'].value, 'Test Person');
  assert.equal(by['Token launch date'].value, '');
  assert.match(by['Core metrics and analytics source'].value, /wallets with a pass or a follow: 3; Holder Passes: 2; follows: 4/);
  assert.match(by['Core metrics and analytics source'].value, /wallet lookups: 5; API calls from programs: 0; MCP calls: 1/);
  assert.equal(by['X submission post URL'].value, 'https://x.com/a/status/77');
  const post = by['Submission post'];
  assert.equal(post.value.split('\n\n').length, 3);
  assert.ok(!post.x.over, `post is ${post.x.length} on X, limit ${rules.maxChars}`);
});

test('a missing measurement or owner value leaves the slot and is reported, so the page exits 1', () => {
  const { missing } = build(REAL, slotValues({ audit: null, stats: null, bip: { posts: [] }, submission: SUBMISSION }));
  for (const k of ['legal_name', 'telegram_handle', 'tokens', 'stocks_ticked', 'submission_post_url', 'top_posts', 'distinct_users'])
    assert.ok(missing.includes(k), k);
});

test('a required section with an empty value is missing; (empty) is a blank on purpose', () => {
  const md = '# D\n\n## A\n\n(empty)\n\n## B\n\n{x}\n';
  assert.deepEqual(build(md, { x: '' }).missing, ['B']);
  assert.deepEqual(build(md, {}).missing, ['x']);
  assert.deepEqual(build(md, { x: 'y' }).missing, []);
});

test('SPXCc is ticked only when the engine lists SPCXc that day; nothing is ticked without a symbol list', () => {
  const opts = SUBMISSION.stockOptions;
  assert.ok(opts.includes('SPXCc'));
  assert.deepEqual(tickedStocks(opts, SUBMISSION.stockAliases, ['NVDAc', 'SPCXc', 'SNDKc']), ['NVDAc', 'SPXCc', 'SNDKc']);
  assert.deepEqual(tickedStocks(opts, SUBMISSION.stockAliases, ['NVDAc', 'SNDKc']), ['NVDAc', 'SNDKc']);
  assert.deepEqual(tickedStocks(opts, {}, ['NVDAc', 'SPCXc']), ['NVDAc'], 'without the alias the form label is not matched');
  assert.equal(tickedStocks(opts, SUBMISSION.stockAliases, null), null);
  assert.equal(slotValues({ stats: { symbols: [] }, submission: SUBMISSION }).stocks_ticked, undefined);
});

test('top posts: newest first, at most topPosts, never the submission post; post_urls stay in date order', () => {
  const v = slotValues({ bip: { ...bip, posts: [...bip.posts, { status: 'sent', url: 'https://x.com/a/status/77', sentAt: '2026-12-13T00:00:00Z' }] }, submission: SUBMISSION });
  assert.equal(v.top_posts, 'https://x.com/a/status/4\nhttps://x.com/a/status/3\nhttps://x.com/a/status/2');
  const w = slotValues({ bip, submission: SUBMISSION });
  assert.equal(w.post_urls, 'https://x.com/a/status/1\nhttps://x.com/a/status/2\nhttps://x.com/a/status/3\nhttps://x.com/a/status/4');
  assert.equal(slotValues({ bip: { posts: [] } }).top_posts, undefined);
});

test('owner values come from the fact register command, with the prefix once; an unreadable value stays absent', () => {
  const calls = [];
  const rec = (nilai) => JSON.stringify([{ kunci: 'k', nilai }]);
  const run = (args) => {
    calls.push(args);
    if (args[1] === 'telegram') return rec('handle');
    if (args[1] === 'pemilik') throw new Error('no register here');
    return '';
  };
  assert.deepEqual(ownerValues(SUBMISSION.owner, run), { telegram_handle: '@handle' });
  assert.deepEqual(calls, [['dapat', 'pemilik', 'nama_penuh', '--json'], ['dapat', 'telegram', 'nama_pengguna', '--json']]);
  assert.deepEqual(ownerValues({ t: { fakta: ['a', 'b'], prefix: '@' } }, () => rec('@x')), { t: '@x' });
  assert.deepEqual(ownerValues({ t: { fakta: ['a', 'b'] } }, () => rec('two\nlines')), {});
  assert.deepEqual(ownerValues({ t: { fakta: ['a', 'b'] } }, () => 'plain text, not JSON'), {});
  assert.deepEqual(ownerValues({ t: { fakta: ['a', 'b'] } }, () => JSON.stringify([{ nilai: 'a' }, { nilai: 'b' }])), {});
});

test('a zero is a measured value, not a missing one', () => {
  const v = slotValues({ audit: { toBlock: 1, distinctUsers: 0, notices: 0, passes: 0, followers: 0 }, auditAt: null, stats: null, bip: {} });
  assert.equal(v.distinct_users, '0');
  assert.equal(v.passes, '0');
  assert.deepEqual(fill('{distinct_users}/{audit_date}', v), { text: '0/{audit_date}', missing: ['audit_date'] });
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
  const page = html({ fields: [{ title: 'X', value: '<b>&', note: '', missing: [] }], missing: [], measuredAt: {} });
  assert.match(page, /&lt;b&gt;&amp;/);
  assert.match(page, /execCommand\('copy'\)/);
  assert.doesNotMatch(page, /localStorage|sessionStorage|<script src/);
});

test('a post over rules.maxChars by X weighting is flagged on the page, links weigh urlChars', () => {
  const rules = { maxChars: 30, urlChars: 23, urlTlds: ['com'] };
  assert.deepEqual(xCheck('see pegang.sasateguh.com/skill.md', rules), { length: 27, max: 30, over: false });
  assert.equal(xCheck('see more at pegang.sasateguh.com', rules).over, true);
  const { fields } = build('# D\n\n## Submission post\n\nsee more at pegang.sasateguh.com\n', {}, rules);
  assert.equal(fields[0].x.over, true);
  const page = html({ fields, missing: [], measuredAt: {} });
  assert.match(page, /Too long for X: 35 &gt; 30/);
  assert.match(page, /35 of 30 characters as X counts them/);
});

test('a section that opens with a fenced block pastes the block with its line breaks, the rest is guidance', () => {
  const body = '```\nLine one.\n\nLine two\nstill two.\n```\n\nGuidance for the owner.';
  assert.deepEqual(pasteValue(body), { value: 'Line one.\n\nLine two\nstill two.', note: 'Guidance for the owner.' });
  assert.deepEqual(pasteValue('First line\nsame paragraph.\n\nNote.'), { value: 'First line same paragraph.', note: 'Note.' });
});
