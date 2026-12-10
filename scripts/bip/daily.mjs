// Daily build-in-public post: picks the post for a date from config/bip.json (v2), measures every number it names on the live
// service (and GeckoTerminal for holder counts), fills the template from docs/bip/, and checks the result against the rules
// (length with URLs counted as X counts them, required tags, forbidden phrases, claims, stale numbers, unfilled placeholders).
// Usage: node scripts/bip/daily.mjs --date YYYY-MM-DD [--n <post>] [--measure-out <file.json>]
// Prints one JSON object; exit 0 = ready to post, exit 1 = held (the errors say why). Nothing in the repo is written.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { postTexts, sections } from './owner-page.mjs';
import { addressFor, parseHolders } from './holders.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const DAY_MS = 86_400_000;

/** Day 1 = firstDay; both are YYYY-MM-DD calendar dates. */
export const dayNumber = (date, firstDay) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${firstDay}T00:00:00Z`)) / DAY_MS) + 1;

/** Calendar date of an instant in a time zone, as YYYY-MM-DD. */
export const localDate = (instant, timeZone) => new Date(instant).toLocaleDateString('en-CA', { timeZone });

/** Length as X counts it: every link (with or without scheme) counts as urlChars. */
export function xLength(text, rules) {
  const re = new RegExp(`(?:https?://)?(?:[a-z0-9-]+\\.)+(?:${rules.urlTlds.join('|')})(?:/[^\\s]*)?`, 'gi');
  let n = text.length;
  for (const m of text.matchAll(re)) n += rules.urlChars - m[0].length;
  return n;
}

/** Reads a dotted path; a numeric -1 segment means the last item. */
export function pick(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : Array.isArray(o) && k === '-1' ? o[o.length - 1] : o[k]), obj);
}

const trimZeros = (s) => s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');

/** Formats a measured value for a post; null/undefined stays null (not measured). */
export function format(value, kind, ctx) {
  if (value === null || value === undefined || value === '') return null;
  switch (kind) {
    case 'int': return Number(value).toLocaleString(ctx.numberLocale, { maximumFractionDigits: 0 });
    case 'wad': {
      const v = BigInt(value), scale = 10n ** 12n;
      const micro = (v + scale / 2n) / scale; // 6 decimals, rounded half up
      return trimZeros(`${micro / 1_000_000n}.${String(micro % 1_000_000n).padStart(6, '0')}`);
    }
    case 'monthDayUtc': return new Date(Number(value) * 1000).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });
    // The feed gives tx as a full explorer URL, the API as a bare hash: keep only the hash so the URL is never doubled.
    case 'txUrl': return `${ctx.explorerTx}${String(value).match(/0x[0-9a-fA-F]{64}$/)?.[0] ?? value}`;
    case 'text': return String(value);
    default: throw new Error(`daily: unknown format ${kind}`);
  }
}

/** Fills {name} placeholders; returns the text and the names that had no value. */
export function fillTemplate(tpl, values) {
  const missing = [];
  const text = tpl.replace(/\{(\w+)\}/g, (m, k) => {
    if (values[k] === null || values[k] === undefined) { missing.push(k); return m; }
    return String(values[k]);
  });
  return { text, missing };
}

/** Incentive offers (limits.json bip.incentivePatterns) and build-method mentions (language.aiMentionPatterns), case-insensitive. */
export function patternErrors(text, { incentive = [], aiMention = [] }) {
  const errors = [];
  for (const p of incentive) if (new RegExp(p, 'i').test(text)) errors.push(`incentive pattern: ${p}`);
  for (const p of aiMention) if (new RegExp(p, 'im').test(text)) errors.push(`ai mention: ${p}`);
  return errors;
}

/** The text-pattern lists from config/limits.json. */
export const textPatterns = (limits) => ({ incentive: limits.bip.incentivePatterns, aiMention: limits.language.aiMentionPatterns });

/** All reasons a post may not go out; empty = ready. */
export function checkPost(text, { rules, forbidden, missing = [], measuredAt = {}, now, tags = [], incentive = [], aiMention = [] }) {
  const errors = [];
  for (const k of missing) errors.push(`not measured: ${k}`);
  if (/\{\w+\}/.test(text)) errors.push('unfilled placeholder');
  const len = xLength(text, rules);
  if (len > rules.maxChars) errors.push(`too long: ${len} > ${rules.maxChars}`);
  if (!text.startsWith(rules.dayPrefix)) errors.push(`must start with "${rules.dayPrefix}"`);
  for (const tag of new Set([...rules.requiredTags, ...tags])) if (!text.includes(tag)) errors.push(`missing tag ${tag}`);
  const lower = text.toLowerCase();
  for (const p of forbidden) if (lower.includes(p.toLowerCase())) errors.push(`forbidden phrase: ${p}`);
  for (const p of rules.claimPatterns) if (new RegExp(p, 'i').test(text)) errors.push(`claim pattern: ${p}`);
  for (const p of rules.stalePatterns) { const m = new RegExp(p).exec(text); if (m) errors.push(`stale number: ${m[0]}`); }
  errors.push(...patternErrors(text, { incentive, aiMention }));
  for (const [k, at] of Object.entries(measuredAt)) {
    const age = (now - Date.parse(at)) / 3_600_000;
    if (!(age <= rules.measureMaxAgeHours)) errors.push(`stale measurement: ${k} measured ${at}`);
  }
  return errors;
}

/** The schedule entry for a date (or post number), and its template text for the flags that are on. */
// The daily post task window in UTC from config/bip.json postWindow: opens at startUtc on the post date, closes at the
// 'same-day'/'next-day' deadline, clamped to notAfter. Throws on a malformed window so a bad config never posts on old times.
export function postWindow(date, win) {
  const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
  const m = /^(same-day|next-day) (\d{2}:\d{2}) UTC$/.exec(win?.deadline ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !hhmm.test(win?.startUtc ?? '') || !m || !hhmm.test(m[2])) {
    throw new Error(`postWindow: bad window ${JSON.stringify(win)} for ${date}`);
  }
  const from = Date.parse(`${date}T${win.startUtc}:00Z`);
  let until = Date.parse(`${date}T${m[2]}:00Z`) + (m[1] === 'next-day' ? DAY_MS : 0);
  if (win.notAfter) until = Math.min(until, Date.parse(win.notAfter));
  if (!(until > from)) throw new Error(`postWindow: window for ${date} closes before it opens`);
  const iso = (t) => new Date(t).toISOString().replace('.000Z', 'Z');
  return { from: iso(from), until: iso(until), retryEachTick: win.retryEachTick === true };
}

export function choosePost(bip, flags, { date, n }) {
  const entry = n != null ? bip.posts.find((p) => p.n === n) : bip.posts.find((p) => p.date === date && !p.status && p.second !== true); // a second post is only made with --n
  if (!entry) return null;
  if (entry.when && !flags[entry.when]) return { entry, held: `flag ${entry.when} is off` };
  let variant = null;
  if (entry.variants) variant = Object.entries(entry.variants).find(([, flag]) => flags[flag])?.[0] ?? entry.otherwise;
  const media = typeof entry.media === 'object' && entry.media ? entry.media[variant] : entry.media;
  return { entry, variant, media };
}

export function templateFor(md, variant) {
  const sec = sections(md);
  const body = variant ? sec[`Post (${variant})`] : sec.Post;
  const [tpl] = postTexts(body ?? '');
  if (!tpl) throw new Error(`daily: no template block for ${variant ?? 'Post'}`);
  return tpl;
}

/** Placeholder names used by a template, except the computed {day}. */
export const placeholders = (tpl) => [...new Set([...tpl.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].filter((k) => k !== 'day');

async function getJson(url) {
  const res = await fetch(url, { headers: { accept: 'application/json', 'x-pegang-measure': '1' } });
  if (res.status === 403 || res.status === 429) throw new Error(`stop: HTTP ${res.status} from ${new URL(url).host}`);
  if (!res.ok) throw new Error(`daily: HTTP ${res.status} for ${url}`);
  return res.json();
}

/** Measures the named values; each keeps its own source and time. Network reads are cached per source. */
export async function measure(names, bip, { site, gecko, vectors, fetchJson = getJson }) {
  const cache = new Map();
  const once = (url) => { if (!cache.has(url)) cache.set(url, fetchJson(url).then((body) => ({ body, at: new Date().toISOString() }))); return cache.get(url); };
  const out = {};
  for (const name of names) {
    const m = bip.measures[name];
    if (!m) throw new Error(`daily: no measure named ${name}`);
    let raw, url, at;
    if (m.from === 'stats') { url = `${site}/api/stats`; ({ body: raw, at } = await once(url)); raw = pick(raw, m.field); }
    else if (m.from === 'token') { url = `${site}/api/t/${m.symbol}`; ({ body: raw, at } = await once(url)); raw = pick(raw, m.field); }
    else if (m.from === 'holders') {
      url = `${gecko}/networks/base/tokens/${addressFor(m.symbol, vectors)}/info`;
      const r = await once(url); at = r.at; raw = parseHolders(r.body).holders;
    } else if (m.from === 'feed') {
      url = `${site}/feed.json`; const r = await once(url); at = r.at;
      const onchain = (r.body.items ?? []).map((i) => i._pegang).filter((p) => p?.tx).sort((a, b) => a.id - b.id)[0];
      raw = onchain ? pick(onchain, m.field) : null;
    } else throw new Error(`daily: unknown source ${m.from}`);
    out[name] = { raw: raw ?? null, measuredAt: at, source: url, format: m.format, explorer: m.explorer ?? null };
  }
  return out;
}

export async function buildPost({ date, n, now = Date.now(), fetchJson } = {}) {
  const bip = readJson('config/bip.json');
  const flags = readJson('config/flags.json');
  const limits = readJson('config/limits.json');
  const forbidden = limits.language.forbiddenPhrases;
  const site = limits.web.public_url;
  const chosen = choosePost(bip, flags, { date, n });
  if (!chosen) return { date, ready: false, errors: [`no post scheduled for ${date}`] };
  const { entry, variant, media, held } = chosen;
  const postDate = date ?? localDate(now, bip.timezone);
  const base = {
    n: entry.n, topic: entry.topic, date: postDate, day: dayNumber(postDate, bip.firstDay), variant: variant ?? null, media: media ?? null,
    window: postWindow(postDate, bip.postWindow),
  };
  if (held) return { ...base, ready: false, errors: [held] };
  const file = `docs/bip/${String(entry.n).padStart(2, '0')}-${entry.topic}.md`;
  const tpl = templateFor(read(file), variant);
  const measured = await measure(placeholders(tpl), bip, {
    site, gecko: readJson('config/mainnet.json').geckoTerminalApi, vectors: readJson('evidence/vectors.json'), fetchJson,
  });
  const ctx = { numberLocale: bip.rules.numberLocale, explorerTx: bip.explorerTx };
  const values = { day: base.day };
  for (const [k, v] of Object.entries(measured)) values[k] = format(v.raw, v.format, v.explorer ? { ...ctx, explorerTx: bip[v.explorer] } : ctx);
  const { text, missing } = fillTemplate(tpl, values);
  const measuredAt = Object.fromEntries(Object.entries(measured).map(([k, v]) => [k, v.measuredAt]));
  const errors = checkPost(text, { rules: bip.rules, forbidden, missing, measuredAt, now, tags: entry.tags ?? [], ...textPatterns(limits) });
  return { ...base, file, text, length: xLength(text, bip.rules), measured, ready: errors.length === 0, errors };
}

async function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const date = arg('--date');
  const n = arg('--n') ? Number(arg('--n')) : undefined;
  if (!date && n === undefined) throw new Error('usage: node scripts/bip/daily.mjs --date YYYY-MM-DD [--n <post>] [--measure-out <file>]');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('daily: --date must be YYYY-MM-DD');
  const post = await buildPost({ date, n });
  const out = arg('--measure-out');
  if (out) writeFileSync(out, `${JSON.stringify(post, null, 2)}\n`);
  console.log(JSON.stringify(post));
  return post.ready ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((rc) => process.exit(rc), (e) => { console.error(e.message); process.exit(2); });
}
