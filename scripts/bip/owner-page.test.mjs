// Offline checks for the owner post-kit page and the holder-count parser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { esc, fill, postTexts, render, sections } from './owner-page.mjs';
import { addressFor, parseHolders } from './holders.mjs';

const t = {
  lang: 'en', title: 'T', held: 'HELD-BANNER', post: 'Post {n}: {topic}', target: 'Target {date}', noTarget: 'none',
  copy: 'Copy', copied: 'Copied', chars: '{count} chars', media: 'Media', status: 'Status', apply: 'Apply',
  applyNote: 'note', optional: 'Optional', bankr: 'Group', generated: 'Gen {time}',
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
