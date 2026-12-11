// Fills a dated build-in-public thread with numbers read from the live site just before it is posted.
// The template holds the posts, split by a line with only config/bip.json thread.separator; {name} is a measure in
// config/bip.json measures. Exit 0 = every number read and every post passes the rules (the filled file is written);
// 1 = a number is missing, a post breaks a rule, or a zeroOnly number is not 0 (nothing is written); 2 = usage error.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fillTemplate, format, measure, patternErrors, placeholders, textPatterns, xLength } from './daily.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Posts of a thread file, outer blank lines trimmed; blank lines inside a post are kept. */
export function splitThread(text, separator) {
  return text.split(new RegExp(`^${escapeRe(separator)}[ \\t]*$`, 'm')).map((p) => p.replace(/^\s*\n|\s+$/g, '')).filter((p) => p !== '');
}

export const joinThread = (posts, separator) => `${posts.join(`\n${separator}\n`)}\n`;

/** Rule problems for a filled thread: count, length per post, tags on the last post, phrases and patterns. */
export function checkThread(posts, { rules, thread, forbidden = [], incentive = [], aiMention = [] }) {
  const errors = [];
  if (posts.length < thread.minPosts || posts.length > thread.maxPosts) errors.push(`thread has ${posts.length} posts, allowed ${thread.minPosts}-${thread.maxPosts}`);
  posts.forEach((text, i) => {
    const at = `post ${i + 1}`;
    if (/\{\w+\}/.test(text)) errors.push(`${at}: unfilled placeholder`);
    const len = xLength(text, rules);
    if (len > rules.maxChars) errors.push(`${at}: too long: ${len} > ${rules.maxChars}`);
    const lower = text.toLowerCase();
    for (const p of forbidden) if (lower.includes(p.toLowerCase())) errors.push(`${at}: forbidden phrase: ${p}`);
    for (const p of rules.claimPatterns) if (new RegExp(p, 'i').test(text)) errors.push(`${at}: claim pattern: ${p}`);
    for (const p of rules.stalePatterns) { const m = new RegExp(p).exec(text); if (m) errors.push(`${at}: stale number: ${m[0]}`); }
    for (const e of patternErrors(text, { incentive, aiMention })) errors.push(`${at}: ${e}`);
  });
  const last = posts.at(-1) ?? '';
  for (const tag of rules.requiredTags) if (!last.includes(tag)) errors.push(`last post: missing tag ${tag}`);
  return errors;
}

/** Fills the template from measured values; zeroOnly values other than 0 are errors, not text. */
export function fillThread(template, measured, { rules, thread }) {
  const errors = [];
  const values = {};
  for (const [name, m] of Object.entries(measured)) {
    values[name] = format(m.raw, m.format, { numberLocale: rules.numberLocale });
    if (thread.zeroOnly.includes(name) && m.raw !== null && Number(m.raw) !== 0) {
      errors.push(`${name} is ${m.raw}: the thread wording assumes 0, rewrite the post before it goes out`);
    }
  }
  const { text, missing } = fillTemplate(template, values);
  for (const k of missing) errors.push(`not measured: ${k}`);
  return { text, errors };
}

export async function buildThread(template, { fetchJson } = {}) {
  const bip = readJson('config/bip.json');
  const limits = readJson('config/limits.json');
  const cfg = { rules: bip.rules, thread: bip.thread };
  const names = placeholders(template);
  const measured = await measure(names, bip, { site: limits.web.public_url, ...(fetchJson ? { fetchJson } : {}) });
  const filled = fillThread(template, measured, cfg);
  const posts = splitThread(filled.text, bip.thread.separator);
  const errors = [...filled.errors, ...checkThread(posts, { ...cfg, forbidden: limits.language.forbiddenPhrases, ...textPatterns(limits) })];
  const sources = Object.fromEntries(Object.entries(measured).map(([k, m]) => [k, { value: m.raw, source: m.source, measuredAt: m.measuredAt }]));
  return { ready: errors.length === 0, errors, posts, sources, separator: bip.thread.separator };
}

async function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const input = arg('--in');
  const out = arg('--out');
  const statsFile = arg('--stats-file');
  if (!input || !out) { console.error('usage: node scripts/bip/thread.mjs --in <template> --out <file> [--stats-file <json>]'); return 2; }
  const fetchJson = statsFile ? async () => JSON.parse(readFileSync(statsFile, 'utf8')) : undefined;
  const r = await buildThread(readFileSync(input, 'utf8'), { fetchJson });
  if (r.ready) writeFileSync(out, joinThread(r.posts, r.separator));
  console.log(JSON.stringify({ ready: r.ready, errors: r.errors, sources: r.sources, posts: r.posts.length }));
  return r.ready ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((rc) => process.exit(rc), (e) => { console.error(e.message); process.exit(1); });
}
