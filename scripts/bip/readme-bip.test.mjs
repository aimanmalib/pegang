import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { READMES, blocks, published, render, replaceBlock, unknownLinks } from './readme-bip.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const bip = JSON.parse(read('config/bip.json'));
const strings = (lang) => JSON.parse(read(`config/i18n/${lang}.json`));

// Frozen fixture: the shape of config/bip.json, not the owner's data.
const fixture = {
  readme: { demoVideo: { url: 'https://www.loom.com/share/abc', seconds: 90 } },
  posts: [
    { n: '2', day: '3', date: '2026-12-03', status: 'sent', url: 'https://x.com/acct/status/2', sentAt: '2026-12-03T10:00:00Z' },
    { n: '1', day: '2', date: '2026-12-02', status: 'sent', url: 'https://x.com/acct/status/1', sentAt: '2026-12-02T10:00:00Z' },
    { n: '3', day: '4', date: '2026-12-04', status: 'sent' },
    { n: '4', day: '5', date: '2026-12-05', status: 'skipped', reason: 'r' },
  ],
  submissionPost: { url: 'https://x.com/acct/status/9', sentAt: '2026-12-04T12:00:00Z' },
};
const S = { readmeBip: { demoVideo: 'Demo video ({seconds} s)', day: 'Day {day}', submission: 'Submission post', none: 'None.', youtube: 'YouTube ({seconds} s)', loom: 'Loom copy' } };

test('published lists sent posts with a url in time order, then the submission post', () => {
  assert.deepEqual(published(fixture).map((p) => p.url), [
    'https://x.com/acct/status/1', 'https://x.com/acct/status/2', 'https://x.com/acct/status/9',
  ]);
});

test('blocks write the video line and one dated line per published post', () => {
  const b = blocks(fixture, S);
  assert.match(b.video, /href="https:\/\/www\.loom\.com\/share\/abc">▶︎ Demo video \(90 s\)</);
  assert.equal(b.bip.split('\n')[0], '- 2026-12-02: [Day 2](https://x.com/acct/status/1)');
  assert.equal(b.bip.split('\n')[2], '- 2026-12-04: [Submission post](https://x.com/acct/status/9)');
  assert.equal(blocks({ ...fixture, posts: [], submissionPost: undefined }, S).bip, 'None.');
});

test('replaceBlock keeps one-line markers inline', () => {
  assert.equal(replaceBlock('<p><!-- v:start -->old<!-- v:end --></p>', 'v', 'new'), '<p><!-- v:start -->new<!-- v:end --></p>');
});

test('replaceBlock throws when a marker is missing', () => {
  assert.throws(() => replaceBlock('no markers', 'bip', 'x'), /markers/);
});

test('a link written by hand into the bip block is caught', () => {
  const doc = render('<p><!-- video:start --><!-- video:end --></p>\n<!-- videos:start -->\n<!-- videos:end -->\n<!-- bip:start -->\n<!-- bip:end -->\n', fixture, S);
  assert.deepEqual(unknownLinks(doc, fixture), []);
  const forged = doc.replace('<!-- bip:end -->', '- 2026-12-05: [Day 6](https://x.com/acct/status/666)\n<!-- bip:end -->');
  assert.deepEqual(unknownLinks(forged, fixture), ['https://x.com/acct/status/666']);
});

for (const [lang, file] of Object.entries(READMES)) {
  test(`${file} blocks are what the script writes from config/bip.json (no drift)`, () => {
    const text = read(file);
    assert.equal(render(text, bip, strings(lang)), text, 'run node scripts/bip/readme-bip.mjs');
  });

  test(`${file} links only posts that config/bip.json records as sent`, () => {
    assert.deepEqual(unknownLinks(read(file), bip), []);
  });

  test(`${file} puts the demo video line straight after the title`, () => {
    const lines = read(file).split('\n').filter((l) => l.trim());
    const h1 = lines.findIndex((l) => l.startsWith('<h1'));
    assert.match(lines[h1 + 1], /<!-- video:start --><a href="([^"]+)">.+<\/a><!-- video:end -->/);
    assert.ok(lines[h1 + 1].includes(`href="${bip.readme.demoVideo.url}"`));
  });
}

test('the header carries one video link; the Video section lists every copy of the same video (PL-40)', () => {
  const lm = { ...fixture, readme: { demoVideo: { url: 'https://youtu.be/xyz', seconds: 90, loom: 'https://www.loom.com/share/abc' } } };
  const b = blocks(lm, S);
  assert.equal(b.video, '<a href="https://youtu.be/xyz">▶︎ Demo video (90 s)</a>');
  assert.ok(!b.video.includes('loom.com'));
  assert.equal(b.videos, '- YouTube (90 s): https://youtu.be/xyz\n- Loom copy: https://www.loom.com/share/abc');
  assert.equal(blocks(fixture, S).videos, '- YouTube (90 s): https://www.loom.com/share/abc');
  const doc = '<p><!-- video:start --><!-- video:end --></p>\n<!-- videos:start -->\n<!-- videos:end -->\n<!-- bip:start -->\n<!-- bip:end -->\n';
  assert.ok(render(doc, lm, S).includes('<!-- videos:start -->\n- YouTube (90 s): https://youtu.be/xyz\n- Loom copy: https://www.loom.com/share/abc\n<!-- videos:end -->'));
  assert.throws(() => render(doc.replace('<!-- videos:start -->', ''), lm, S), /videos/);
});

for (const [lang, file] of Object.entries(READMES)) {
  test(`${file}: exactly one video link in the first 60 lines (the header), and it is the configured one`, () => {
    const head = read(file).split('\n').slice(0, 60).join('\n');
    const links = [...head.matchAll(/https:\/\/(?:youtu\.be|www\.youtube\.com|www\.loom\.com|vimeo\.com)\/[^\s"')<]+/g)].map((m) => m[0]);
    assert.deepEqual([...new Set(links)], [bip.readme.demoVideo.url], `${lang} header videos`);
  });
}
