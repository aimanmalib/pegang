// Offline checks for the Project Showcase parser (fixtures are written here, never fetched).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseShowcase, projects, showcaseSection } from './showcase.mjs';

const cfg = {
  section: 'Project Showcase',
  sectionEnd: '## Frequently Asked Questions',
  match: { names: ['Pegang'], hosts: ['pegang.example'], handles: ['ourhandle'] },
};

const page = (entries) => [
  '# Quest', '### Not a project (before the section)', '[Visit](https://pegang.example)',
  'Project Showcase', '', '## Everything being built this season', '',
  ...entries.flatMap(([name, handle, url]) => [`### ${name}`, '', `[@${handle}](https://x.com/${handle})`, '', 'Agentic Stock Finance', ...(url ? [`[Visit](${url})`] : []), '']),
  '## Frequently Asked Questions', '### Pegang', '[Visit](https://pegang.example)',
].join('\n');

const others = [['Alpha', 'alpha', 'https://alpha.example'], ['Beta', 'beta', null]];

test('not listed: counts only projects inside the section, ignores headings before and after it', () => {
  assert.deepEqual(parseShowcase(page(others), cfg), { listed: false, count: 2 });
});

test('listed by name, by host or by X handle', () => {
  assert.equal(parseShowcase(page([...others, ['pegang', 'someone', null]]), cfg).listed, true);
  assert.equal(parseShowcase(page([...others, ['Other name', 'someone', 'https://pegang.example/w']]), cfg).listed, true);
  const byHandle = parseShowcase(page([...others, ['Other name', 'OurHandle', null]]), cfg);
  assert.deepEqual(byHandle, { listed: true, count: 3, entry: 'Other name' });
});

test('a host that only contains ours is not a match', () => {
  assert.equal(parseShowcase(page([['Fake', 'x', 'https://pegang.example.evil.test']]), cfg).listed, false);
});

test('page without the showcase marker gives listed null, not false', () => {
  assert.deepEqual(parseShowcase('# Quest\n### Pegang\n', cfg), { listed: null, count: null, error: 'showcase section not found' });
});

test('section runs to the end of the page when the end marker is missing', () => {
  const md = 'Project Showcase\n### A\n### B';
  assert.equal(projects(showcaseSection(md, cfg)).length, 2);
});

test('config carries the showcase block with our name, host and handle', () => {
  const bip = JSON.parse(readFileSync(new URL('../../config/bip.json', import.meta.url), 'utf8'));
  const s = bip.showcase;
  assert.match(s.source, /^https:\/\/www\.base\.org\/.+\.md$/);
  assert.ok(s.match.names.length && s.match.hosts.length && s.match.handles.length);
  assert.ok(s.section && s.sectionEnd);
});

test('showcase message (J2b): fills the recorded submission post, passes the reply rules, held without a post on our account', async () => {
  const { showcaseMessage } = await import('./showcase.mjs');
  const { settings } = await import('./distribution.mjs');
  const cfg = settings();
  const m = showcaseMessage(cfg);
  assert.equal(m.ready, true, m.errors.join('; '));
  assert.equal(m.target, cfg.bip.submissionPost.url);
  assert.ok(m.text.includes(cfg.bip.submissionPost.url));
  assert.ok(m.text.includes('@buildonbase') && m.length <= cfg.bip.showcase.message.maxChars);
  const none = showcaseMessage({ ...cfg, bip: { ...cfg.bip, submissionPost: undefined } });
  assert.equal(none.ready, false);
  const other = showcaseMessage({ ...cfg, bip: { ...cfg.bip, submissionPost: { url: 'https://x.com/someoneelse/status/1' } } });
  assert.deepEqual(other.errors.includes('no submission post on the project account'), true);
  const claim = showcaseMessage({ ...cfg, bip: { ...cfg.bip, showcase: { ...cfg.bip.showcase, message: { ...cfg.bip.showcase.message, text: 'The only agent for this. {postUrl}' } } } });
  assert.equal(claim.ready, false);
});
