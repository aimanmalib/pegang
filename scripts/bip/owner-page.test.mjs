// Offline checks for the owner post-kit page and the holder-count parser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closeTime, esc, fill, postTexts, render, sections } from './owner-page.mjs';
import { addressFor, parseArgs, parseHolders } from './holders.mjs';

const t = {
  lang: 'en', title: 'T', held: 'HELD-BANNER', post: 'Post {n}: {topic}', target: 'Target {date}', noTarget: 'none',
  copy: 'Copy', copied: 'Copied', chars: '{count} chars', media: 'Media', status: 'Status', apply: 'Apply',
  applyNote: 'note', optional: 'Optional', bankr: 'Group', generated: 'Gen {time}', closes: 'Closes {date} / {utc} UTC',
};
const bip = { communities: { bankr: 'https://t.me/+x' }, posts: [{ n: 1, target: '2026-11-17', topic: 'start' }] };
const base = { posts: [{ n: 1, texts: ['Day 1. <b>x</b> & y'], media: 'None yet.' }], apply: { 'Project name': 'Pegang' }, bip, t, now: 'now' };

test('held page shows the banner, escaped post text, character count and apply answers', () => {
  const html = render({ ...base, released: false });
  assert.match(html, /HELD-BANNER/);
  assert.match(html, /Day 1\. &lt;b&gt;x&lt;\/b&gt; &amp; y/);
  assert.match(html, /19 chars/);
  assert.match(html, /Post 1: start/);
  assert.match(html, /Target 2026-11-17/);
  assert.match(html, /<h3>Project name<\/h3>/);
  assert.match(html, /href="https:\/\/t\.me\/\+x"/);
  assert.match(html, /execCommand\('copy'\)/);
  assert.doesNotMatch(html, /localStorage/);
});

test('released page drops the banner', () => {
  assert.doesNotMatch(render({ ...base, released: true }), /HELD-BANNER/);
});

test('markdown helpers', () => {
  const md = '# T\n\n## Post\n\n```text\nDay 1. a\n```\n\n```text\nsecond\n```\n\n## Media\n\nNone yet.\n';
  assert.deepEqual(postTexts(md), ['Day 1. a', 'second']);
  assert.equal(sections(md).Media, 'None yet.');
  assert.equal(fill('{a} {b}', { a: 1 }), '1 {b}');
  assert.equal(esc(`"'`), '&quot;&#39;');
});

test('holder parser reads holders.count and refuses other shapes', () => {
  assert.deepEqual(parseHolders({ data: { attributes: { holders: { count: 5, last_updated: 'x' } } } }), { holders: 5, lastUpdated: 'x' });
  assert.throws(() => parseHolders({ data: { attributes: {} } }));
  assert.equal(addressFor('A', { vectors: [{ symbol: 'A', address: '0x1' }] }), '0x1');
  assert.throws(() => addressFor('B', { vectors: [] }));
});

test('page lists the newest post first and states the close time when the schedule has one', () => {
  const posts = [{ n: 1, texts: ['Day 1. old'], media: '' }, { n: 11, texts: ['Day 19. new'], media: '' }];
  const sched = { ...bip, timezone: 'Asia/Kuala_Lumpur', closesAt: '2026-12-12T23:59:00Z' };
  const html = render({ ...base, posts, bip: sched, released: true });
  assert.ok(html.indexOf('Day 19. new') < html.indexOf('Day 1. old'));
  assert.match(html, /Closes Sun,? 13 Dec,? 07:59 \/ 2026-12-12 23:59 UTC/); // ICU versions differ on commas
  assert.doesNotMatch(render({ ...base, released: true }), /Closes/);
  assert.match(closeTime('2026-12-12T23:59:00Z', 'UTC', 'en'), /^Sat,? 12 Dec,? 23:59$/);
});

test('holder args: default file, dated file, and no path outside evidence/bip', () => {
  assert.deepEqual(parseArgs(['NVDAc']), { symbols: ['NVDAc'], out: 'evidence/bip/holders.json' });
  assert.deepEqual(parseArgs(['NVDAc', '--out', 'evidence/bip/holders-2026-12-03.json', 'AAPLc']), {
    symbols: ['NVDAc', 'AAPLc'], out: 'evidence/bip/holders-2026-12-03.json',
  });
  assert.throws(() => parseArgs(['NVDAc', '--out', '../x.json']));
  assert.throws(() => parseArgs(['NVDAc', '--out']));
});

test("today's post sits above the list; a held day shows the reasons and no copy box", () => {
  const tt = { ...t, today: 'Today {date} Day {day}', todayHeld: 'HELD-TODAY' };
  const ready = { date: '2026-12-04', day: 20, ready: true, text: 'Day 20. ready text', errors: [], mediaFile: 'pegang-pos-20261204.png' };
  const html = render({ ...base, t: tt, released: true, today: ready });
  assert.match(html, /Today 2026-12-04 Day 20/);
  assert.ok(html.indexOf('Day 20. ready text') < html.indexOf('Day 1. '));
  assert.match(html, /pegang-pos-20261204\.png/);
  const held = render({ ...base, t: tt, released: true, today: { ...ready, ready: false, errors: ['not measured: notices'] } });
  assert.match(held, /HELD-TODAY/);
  assert.match(held, /not measured: notices/);
  assert.doesNotMatch(held, /id="today"/);
});
