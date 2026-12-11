// README build-in-public blocks (J2c). Writes two generated blocks in README.md (en) and README.ms.md (ms):
//   <!-- video:start -->…<!-- video:end -->    inline, on the line after the title: the ONE demo video link of the header
//                                              (config/bip.json readme.demoVideo.url, the YouTube copy; PL-40: one video in the header)
//   <!-- videos:start --> … <!-- videos:end -->  the Video section further down: every copy of the same demo (YouTube, then Loom)
//   <!-- bip:start --> … <!-- bip:end -->      dated list of published posts: posts with status "sent" and a url, then submissionPost
// Labels come from config/i18n/<lang>.json readmeBip. Links are never written by hand: the test holds every x.com link in the
// bip block to a sent url in config/bip.json, and --check fails when a README differs from what this script writes.
// Usage: node scripts/bip/readme-bip.mjs [--check]   (exit 1 with --check when a README is out of date)
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
export const READMES = { en: 'README.md', ms: 'README.ms.md' };

const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

/** Published posts in time order: progress posts with status sent and a url, then the submission post when it has a url. */
export function published(bip) {
  const posts = bip.posts
    .filter((p) => p.status === 'sent' && p.url)
    .map((p) => ({ date: (p.sentAt ?? p.date).slice(0, 10), url: p.url, day: p.day, at: p.sentAt ?? p.date }));
  const sub = bip.submissionPost;
  if (sub?.url) posts.push({ date: (sub.sentAt ?? '').slice(0, 10), url: sub.url, submission: true, at: sub.sentAt ?? '' });
  return posts.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

/** The generated blocks for one language. */
export function blocks(bip, strings) {
  const s = strings.readmeBip;
  const v = bip.readme.demoVideo;
  const video = `<a href="${v.url}">▶︎ ${fill(s.demoVideo, { seconds: v.seconds })}</a>`;
  const list = published(bip).map((p) => `- ${p.date}: [${p.submission ? s.submission : fill(s.day, { day: p.day })}](${p.url})`);
  // Further copies of the same video (Loom) live in the Video section, never in the header: one video there (PL-40).
  const copies = [[s.youtube, v.url], ...(v.loom ? [[s.loom, v.loom]] : [])];
  const videos = copies.map(([label, url]) => `- ${fill(label, { seconds: v.seconds })}: ${url}`).join('\n');
  return { video, videos, bip: list.length ? list.join('\n') : s.none };
}

/** Replaces the text between <!-- name:start --> and <!-- name:end -->; markers on one line stay inline. Throws when a marker is missing. */
export function replaceBlock(text, name, body) {
  const start = `<!-- ${name}:start -->`;
  const end = `<!-- ${name}:end -->`;
  const i = text.indexOf(start);
  const j = text.indexOf(end);
  if (i < 0 || j < i) throw new Error(`markers ${start} / ${end} missing`);
  const sep = text.slice(i, j).includes('\n') ? '\n' : '';
  return `${text.slice(0, i + start.length)}${sep}${body}${sep}${text.slice(j)}`;
}

/** Returns the README text with every block rewritten. */
export function render(text, bip, strings) {
  const b = blocks(bip, strings);
  return replaceBlock(replaceBlock(replaceBlock(text, 'video', b.video), 'videos', b.videos), 'bip', b.bip);
}

/** x.com links inside the bip block that are not a sent url in config/bip.json (should always be empty). */
export function unknownLinks(text, bip) {
  const i = text.indexOf('<!-- bip:start -->');
  const j = text.indexOf('<!-- bip:end -->');
  const block = i < 0 || j < i ? '' : text.slice(i, j);
  const known = new Set(published(bip).map((p) => p.url));
  return [...block.matchAll(/https:\/\/(?:x|twitter)\.com\/[^\s)]+/g)].map((m) => m[0]).filter((u) => !known.has(u));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const check = process.argv.includes('--check');
  const bip = readJson('config/bip.json');
  let stale = 0;
  for (const [lang, file] of Object.entries(READMES)) {
    const path = join(ROOT, file);
    const text = readFileSync(path, 'utf8');
    const next = render(text, bip, readJson(`config/i18n/${lang}.json`));
    if (next === text) continue;
    if (check) { console.error(`${file} is out of date: run node scripts/bip/readme-bip.mjs`); stale++; continue; }
    writeFileSync(`${path}.tmp`, next);
    renameSync(`${path}.tmp`, path);
    console.log(`${file} updated`);
  }
  process.exit(stale ? 1 : 0);
}
