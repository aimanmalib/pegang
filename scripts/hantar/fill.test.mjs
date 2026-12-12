// node --test scripts/hantar/fill.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bankrCatalog, build, metricsOrderProblems, checkRepoOrDocs, chooseRepoOrDocs, chooseSocials, linkValues, fill, html, newest, ownerValues, pasteValue, sections, slotValues, stampOf, tickedStocks, topUrl, xCheck } from './fill.mjs';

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
  usage7d: { wallet_lookups: 5, v1_calls_program: 0, skill_fetches: 3, mcp_calls: 1 },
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
  bankrSkill: {
    prUrl: 'https://github.com/o/skills/pull/1',
    state: 'open',
    formText: { open: 'Submitted, under review: {url}', merged: 'Available: {url}' },
  },
};
const holders = { measuredAt: '2026-12-10T01:20:00Z', tokens: { NVDAc: { holders: 19083, lastUpdated: '2026-12-10T01:10:55Z' } } };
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
  const values = slotValues({ audit, auditAt: '2026-12-08T16:06:00Z', stats, holders, bip, submission: SUBMISSION, owner, repoOrDocs: 'https://pegang.sasateguh.com/docs', socials: 'https://x.com/aimanmalib_' });
  const { fields, missing } = build(REAL, values, rules);
  assert.deepEqual(missing, []);
  const by = Object.fromEntries(fields.map((f) => [f.title, f]));
  assert.equal(by['Legal name'].value, 'Test Person');
  assert.equal(by['Token launch date'].value, '');
  assert.match(by['Core metrics and analytics source'].value, /read at block 69,120,528\): Holder Passes 2, follows 4 so far\./);
  assert.match(by['Core metrics and analytics source'].value, /MCP calls 1, skill file reads 3, wallet lookups 5, API calls from a program 0\./);
  assert.match(by['Project Details'].value, /GeckoTerminal counted 19,083 wallets holding NVDAc on 10 December\./);
  assert.match(by['Project Details'].value, /reads all 236 tokens every five minutes/);
  assert.match(by['Project Details'].value, /Submitted, under review: https:\/\/github\.com\/o\/skills\/pull\/1/);
  assert.equal(by['GitHub repo or technical docs'].value, 'https://pegang.sasateguh.com/docs');
  assert.equal(by['X submission post URL'].value, 'https://x.com/a/status/77');
  const post = by['Submission post'];
  assert.equal(post.value.split('\n\n').length, 3);
  assert.ok(!post.x.over, `post is ${post.x.length} on X, limit ${rules.maxChars}`);
});

test('a missing measurement or owner value leaves the slot and is reported, so the page exits 1', () => {
  const { missing } = build(REAL, slotValues({ audit: null, stats: null, bip: { posts: [] }, submission: SUBMISSION }));
  for (const k of ['legal_name', 'telegram_handle', 'tokens', 'stocks_ticked', 'submission_post_url', 'top_posts', 'passes', 'nvda_holders', 'repo_or_docs', 'socials'])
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

test('top posts: a thread links its last post (the numbers), post_urls keep the opener', () => {
  const thread = { status: 'sent', url: 'https://x.com/a/status/90', sentAt: '2026-12-13T00:00:00Z',
    threadUrls: ['https://x.com/a/status/90', 'https://x.com/a/status/91', 'https://x.com/a/status/95'] };
  const v = slotValues({ bip: { ...bip, posts: [...bip.posts, thread] }, submission: SUBMISSION });
  assert.equal(v.top_posts.split('\n')[0], 'https://x.com/a/status/95');
  assert.ok(v.post_urls.endsWith('https://x.com/a/status/90'));
  assert.equal(topUrl({ url: 'https://x.com/a/status/7', threadUrls: ['not a status'] }), 'https://x.com/a/status/7');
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

test('the filled Project Details answer stays inside the budget in config/submission.json (PH9 6.2)', () => {
  const rules = json('config/bip.json').rules;
  const values = slotValues({ audit, auditAt: '2026-12-08T16:06:00Z', stats, holders, bip, submission: SUBMISSION, owner, repoOrDocs: 'https://pegang.sasateguh.com/docs', socials: 'https://x.com/aimanmalib_' });
  const pd = build(REAL, values, rules).fields.find((f) => f.title === 'Project Details').value;
  const { maxWords, maxChars } = SUBMISSION.projectDetailsBudget;
  assert.doesNotMatch(pd, /\{[a-z_]+\}/, 'every slot is filled before measuring');
  assert.ok(pd.split(/\s+/).filter(Boolean).length <= maxWords, `words over ${maxWords}`);
  assert.ok(pd.length <= maxChars, `characters over ${maxChars}`);
  const over = `${pd} ${'word '.repeat(maxWords)}`;
  assert.ok(over.split(/\s+/).filter(Boolean).length > maxWords, 'the check fails on a text past the budget');
});

test('the PH7/PH9 field texts are pasted as written (slots only where a number is measured on the day)', () => {
  const body = new Map(sections(REAL));
  const v = (s) => pasteValue(body.get(s)).value;
  assert.equal(v('One liner'), 'Pegang is an agent for people who already hold Coinbase tokenized stocks on Base. It reads {tokens} tokens every 5 minutes, writes a notice when a multiplier changes, and shows any wallet in share-equivalent units with the block behind each number.');
  // (iii) = PH9 6.2: the 10 Dec line names the MCP Registry and Glama listings (BUILD-LOG MC2) before the Bankr pull request.
  assert.match(v('Project Details'), /10 Dec: the MCP server was listed in the official MCP Registry and on Glama, and I offered the read-only skill to the BankrBot\/skills catalog \(pull request 915\)\.$/m);
  assert.match(v('Support needed'), /^I need to reach people who already hold tokenized stocks\./);
  assert.match(v('Core metrics and analytics source'), /^Quest period: 5 Nov to 12 Dec 2026\./);
  const live = REAL.match(/Live on Base Mainnet/gi) ?? [];
  assert.equal(live.length, (REAL.match(/Do not tick Live on Base Mainnet/g) ?? []).length, 'only the warning not to tick it may name the option');
  assert.equal(v('Deployment status'), 'Base Sepolia Testnet (not judged less favorably)');
  assert.equal(v('GitHub repo or technical docs'), '{repo_or_docs}');
  assert.equal(v('Project socials'), '{socials}');
});

test('repo link only while the repo is PUBLIC; otherwise the first docs link that answers 200', () => {
  const docs = [{ url: 'https://pegang.sasateguh.com/docs', status: 404 }, { url: 'https://pegang.sasateguh.com/openapi.json', status: 200 }];
  const repo = 'https://github.com/aimanmalib/pegang';
  assert.equal(chooseRepoOrDocs('PUBLIC', repo, docs), repo);
  assert.equal(chooseRepoOrDocs('PRIVATE', repo, docs), 'https://pegang.sasateguh.com/openapi.json');
  assert.doesNotMatch(chooseRepoOrDocs('PRIVATE', repo, docs), /github\.com/);
  assert.equal(chooseRepoOrDocs(null, repo, docs), 'https://pegang.sasateguh.com/openapi.json', 'unknown visibility is not public');
  assert.equal(chooseRepoOrDocs('PRIVATE', repo, [{ url: 'x', status: 500 }]), null);
});

test('checkRepoOrDocs asks gh for the visibility and curl for each link, measuring header on', () => {
  const calls = [];
  const fake = (vis, codes) => (cmd, args) => {
    calls.push([cmd, args]);
    if (cmd === 'gh') return `${vis}\n`;
    return String(codes[args[args.length - 1]] ?? 0);
  };
  const spec = SUBMISSION.repoOrDocs;
  const codes = Object.fromEntries(spec.docsLinks.map((u) => [u, 200]));
  assert.equal(checkRepoOrDocs(spec, fake('PRIVATE', codes)).value, spec.docsLinks[0]);
  assert.ok(calls.some(([c, a]) => c === 'curl' && a.includes('x-pegang-measure: 1')));
  assert.equal(checkRepoOrDocs(spec, fake('PUBLIC', codes)).value, `https://github.com/${spec.repo}`);
  const gone = (cmd) => {
    throw new Error(`${cmd} unavailable`);
  };
  assert.equal(checkRepoOrDocs(spec, gone).value, null);
});

test('socials name the repo only while it is PUBLIC', () => {
  const spec = SUBMISSION.socials;
  const repo = 'https://github.com/aimanmalib/pegang';
  assert.equal(chooseSocials('PUBLIC', spec, repo), `${spec.links.join(spec.separator)}${spec.separator}${repo}`);
  for (const vis of ['PRIVATE', 'INTERNAL', null]) {
    assert.equal(chooseSocials(vis, spec, repo), spec.links.join(spec.separator), String(vis));
    assert.doesNotMatch(chooseSocials(vis, spec, repo), /github\.com/);
  }
  assert.equal(chooseSocials('PRIVATE', { links: [] }, repo), null);
});

test('a PRIVATE repo leaves its own github.com link out of every field of the generated page; PUBLIC shows it', () => {
  const spec = SUBMISSION.repoOrDocs;
  // The private repo is what must not show; a public third-party link (the Bankr catalog PR, BK3) may.
  const own = new RegExp(`github\\.com/${spec.repo.replace('/', '\\/')}`);
  const codes = Object.fromEntries(spec.docsLinks.map((u) => [u, 200]));
  const fake = (vis) => (cmd, args) => (cmd === 'gh' ? `${vis}\n` : String(codes[args[args.length - 1]] ?? 0));
  const page = (vis) => {
    const links = linkValues(checkRepoOrDocs(spec, fake(vis)), SUBMISSION);
    const values = slotValues({ audit, auditAt: '2026-12-08T16:06:00Z', stats, holders, bip, submission: SUBMISSION, owner, ...links });
    const { fields, missing } = build(REAL, values, json('config/bip.json').rules);
    assert.deepEqual(missing, [], vis);
    return { fields, text: html({ fields, missing, measuredAt: {} }) };
  };
  const priv = page('PRIVATE');
  for (const f of priv.fields) assert.doesNotMatch(f.value, own, f.title);
  assert.doesNotMatch(priv.text, own);
  assert.ok(priv.fields.every((f) => !/github\.com\/(?!o\/skills\/pull\/1\b)/.test(f.value)), 'only the catalog PR link may name github.com');
  assert.equal(priv.fields.find((f) => f.title === 'Project socials').value, 'https://x.com/aimanmalib_');
  const pub = page('PUBLIC');
  assert.match(pub.fields.find((f) => f.title === 'Project socials').value, /github\.com\/aimanmalib\/pegang$/);
  assert.match(pub.fields.find((f) => f.title === 'GitHub repo or technical docs').value, /github\.com\/aimanmalib\/pegang$/);
});

test('Bankr catalog sentence follows the PR state; closed or unknown states give no sentence (BK3)', () => {
  const skill = bip.bankrSkill;
  assert.equal(bankrCatalog(skill), 'Submitted, under review: https://github.com/o/skills/pull/1');
  assert.equal(bankrCatalog({ ...skill, state: 'merged' }), 'Available: https://github.com/o/skills/pull/1');
  assert.equal(bankrCatalog({ ...skill, state: 'closed' }), null);
  assert.equal(bankrCatalog({ ...skill, state: 'closed', formText: { ...skill.formText, closed: 'Closed: {url}' } }), null);
  assert.equal(bankrCatalog({ ...skill, prUrl: undefined }), null);
  assert.equal(bankrCatalog(undefined), null);
  const values = slotValues({ bip: { ...bip, bankrSkill: { ...skill, state: 'closed' } } });
  assert.equal(values.bankr_catalog, undefined);
});

test('the real config: open wording says under review and never listed or available (BK3)', () => {
  const real = json('config/bip.json').bankrSkill;
  assert.match(real.formText.open, /submitted to the Bankr skills catalog \(under review\)/);
  assert.doesNotMatch(real.formText.open, /\b(listed|available|partner|endorsed)\b/i);
  assert.match(real.formText.open, /\{url\}/);
});

test('Core metrics (PH8 T2): use from outside before the chain line, the chain zero still stated; a swap or a dropped line is caught', () => {
  const metrics = pasteValue(new Map(sections(REAL)).get('Core metrics and analytics source')).value;
  assert.deepEqual(metricsOrderProblems(metrics), []);
  const lines = metrics.split('\n');
  const o = lines.findIndex((l) => l.startsWith('- Use from outside'));
  const c = lines.findIndex((l) => l.startsWith('- On chain'));
  const swapped = [...lines];
  [swapped[o], swapped[c]] = [lines[c], lines[o]];
  assert.deepEqual(metricsOrderProblems(swapped.join('\n')), ['use from outside comes after the chain line']);
  assert.deepEqual(metricsOrderProblems(lines.filter((_, i) => i !== c).join('\n')), ['no chain line (a zero on chain must stay stated)']);
  const filled = build(REAL, { ...slotValues({ audit, stats }), legal_name: 'x' }).fields.find((f) => f.title === 'Core metrics and analytics source').value;
  assert.match(filled, /Holder Passes 2, follows 4 so far/);
  assert.match(filled, /MCP calls 1, skill file reads 3, wallet lookups 5, API calls from a program 0\./);
});
