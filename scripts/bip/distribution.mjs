// Distribution text (KP25, KP31): fills a reply template from config/bip.json distribution and checks it, and checks the one
// community message. The hand lane posts only text this prints with ready: true; nothing here sends anything.
// Usage: node scripts/bip/distribution.mjs reply --template <id> [--symbol <SYMBOL>] [--live]
//        node scripts/bip/distribution.mjs telegram [--live]
//        node scripts/bip/distribution.mjs telegram-others [--now <ISO>]   (J4h: Sampul + Sharefeed, eligible communities)
//        node scripts/bip/distribution.mjs match --text <post text> --symbols <A,B,...>
//        node scripts/bip/distribution.mjs select --candidates <file> --symbols <A,B,...> [--seen <a,b>] [--now <ISO>] [--live]
//          (authors in docs/bip/log.json are always treated as seen)
// --live = the pass / on-chain follow flow is live (SP5 done); without it a needsLive template is held.
// Prints one JSON object; exit 0 = ready, exit 1 = held (errors say why).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fillTemplate, patternErrors, textPatterns, xLength } from './daily.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

const FULL_ADDRESS = /0x[0-9a-fA-F]{40}/;
const HANDLE = /(^|[^\w])@(\w+)/g;

/** Every reason a reply or community message may not be sent; empty = ready. */
export function checkText(text, { maxChars, rules, forbidden, allowedHandles, needsLive = false, live = false, incentive, aiMention }) {
  const errors = [];
  if (/\{\w+\}/.test(text)) errors.push('unfilled placeholder');
  const len = xLength(text, rules);
  if (len > maxChars) errors.push(`too long: ${len} > ${maxChars}`);
  if (needsLive && !live) errors.push('needs the live pass or follow flow');
  if (FULL_ADDRESS.test(text)) errors.push('full wallet address');
  for (const m of text.matchAll(HANDLE)) if (!allowedHandles.includes(`@${m[2]}`)) errors.push(`handle not allowed: @${m[2]}`);
  const lower = text.toLowerCase();
  for (const p of forbidden) if (lower.includes(p.toLowerCase())) errors.push(`forbidden phrase: ${p}`);
  for (const p of rules.claimPatterns) if (new RegExp(p, 'i').test(text)) errors.push(`claim pattern: ${p}`);
  for (const p of rules.stalePatterns) { const m = new RegExp(p).exec(text); if (m) errors.push(`stale number: ${m[0]}`); }
  errors.push(...patternErrors(text, { incentive, aiMention }));
  return errors;
}

/** Shared check settings from config. */
export function settings(bip = readJson('config/bip.json'), limits = readJson('config/limits.json')) {
  const allowedHandles = bip.rules.requiredTags.filter((t) => t.startsWith('@'));
  return { bip, dist: bip.distribution, base: { rules: bip.rules, forbidden: limits.language.forbiddenPhrases, allowedHandles, ...textPatterns(limits) } };
}

/** One reply: the named template with {symbol} filled. A symbol that is not a plain token symbol is refused. */
export function reply({ id, symbol, live = false }, { dist, base } = settings()) {
  const tpl = dist.replyTemplates.find((t) => t.id === id);
  if (!tpl) return { id, ready: false, errors: [`no reply template ${id}`] };
  const errors = [];
  if (tpl.needsSymbol && !(typeof symbol === 'string' && new RegExp(`^[A-Za-z0-9.]{1,${dist.symbolMaxChars}}$`).test(symbol))) errors.push('needs a token symbol');
  const { text, missing } = fillTemplate(tpl.text, tpl.needsSymbol ? { symbol } : {});
  for (const k of missing) errors.push(`not filled: ${k}`);
  errors.push(...checkText(text, { ...base, maxChars: dist.maxChars, needsLive: !!tpl.needsLive, live }));
  return { id, text, length: xLength(text, base.rules), ready: errors.length === 0, errors: [...new Set(errors)] };
}

/** The community message, once per community in distribution.telegram.communities. */
export function telegram({ live = false }, { bip, dist, base } = settings()) {
  const t = dist.telegram;
  const errors = checkText(t.text, { ...base, maxChars: t.maxChars, needsLive: !!t.needsLive, live });
  for (const c of t.communities) if (!bip.communities[c]) errors.push(`community ${c} has no link in communities`);
  return { communities: t.communities, text: t.text, length: t.text.length, ready: errors.length === 0, errors };
}

/** J4h: the combined Sampul + Sharefeed message. Same checks as the community message, plus the required links and label,
 *  no Pegang link, and the eligible communities: a Pegang message logged at least minHoursAfter before `now`, no second
 *  message logged there yet, and not skipped. Held (not ready) while secondMessageAllowed is false. */
export function telegramOthers({ now = new Date().toISOString(), log = { entries: [] } } = {}, { bip, dist, base } = settings()) {
  const t = dist.telegramOthers;
  const errors = checkText(t.text, { ...base, maxChars: t.maxChars });
  const lower = t.text.toLowerCase();
  for (const s of t.mustInclude) if (!lower.includes(s.toLowerCase())) errors.push(`missing: ${s}`);
  for (const s of t.mustExclude) if (lower.includes(s.toLowerCase())) errors.push(`must not name: ${s}`);
  if (!t.secondMessageAllowed) errors.push('second message per community not allowed by the plan');
  const entries = log.entries ?? [];
  const done = new Set(entries.filter((e) => e.kind === 'telegram-others').map((e) => e.community));
  const skipped = new Set(entries.filter((e) => e.kind === 'skipped').map((e) => e.channel));
  const cutoff = Date.parse(now) - t.minHoursAfter * 3600e3;
  const eligible = entries
    .filter((e) => e.kind === 'telegram' && dist.telegram.communities.includes(e.community) && bip.communities[e.community])
    .filter((e) => Date.parse(e.sentAt) <= cutoff && !done.has(e.community))
    .filter((e) => !skipped.has(`telegram:${e.community}`) && !skipped.has(`telegram2:${e.community}`))
    .map((e) => e.community);
  return { text: t.text, length: t.text.length, eligible, ready: errors.length === 0, errors: [...new Set(errors)] };
}

/** Whether a candidate post is on topic (KP31). A symbol counts only when it is in match.eligibleSymbols AND the engine monitors
 *  it (whole word); the earliest wins so the reply can link that exact token page. Otherwise one of match.phrases (multiplier or
 *  dividend). A post that only says tokenized stocks in general is off topic. */
export function matchPost(text, { dist } = settings(), symbols = []) {
  const s = String(text);
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const eligible = new Set(dist.match.eligibleSymbols ?? []);
  let best = null;
  for (const sym of symbols.filter((x) => eligible.has(x))) {
    const m = new RegExp(`(^|[^\\w$])\\$?${esc(sym)}(?![\\w])`).exec(s);
    if (m && (!best || m.index < best.index)) best = { index: m.index, symbol: sym };
  }
  if (best) return { match: true, by: 'symbol', symbol: best.symbol };
  const lower = s.toLowerCase();
  const phrase = dist.match.phrases.find((p) => lower.includes(p.toLowerCase()));
  return phrase ? { match: true, by: 'phrase', phrase } : { match: false };
}

const STATUS_URL = /^https:\/\/x\.com\/(\w{1,15})\/status\/(\d{1,25})$/;
const handleOf = (author) => (String(author ?? '').match(/@(\w{1,15})\s*$/) || [])[1];

/** Picks today's replies from one candidate file (KP25, KP31). Pure: the caller passes the time, the monitored symbols and every
 *  author already replied to in the Quest (log + pending items). Newest first; at most repliesPerDay, one per author. Symbol posts
 *  rotate through the templates that fit (token page, wallet, follow when live); phrase-only posts get the wallet template. */
export function selectReplies(candidates, { now, symbols = [], seenAuthors = [], live = false }, cfg = settings()) {
  const { dist, base } = cfg;
  const nowMs = Date.parse(now);
  if (!Number.isFinite(nowMs)) throw new Error('selectReplies: now must be an ISO time');
  const seen = new Set([...seenAuthors, ...dist.excludeAuthors].map((a) => a.toLowerCase()));
  const own = new Set(dist.excludeAuthors.map((a) => a.toLowerCase()));
  const exclude = [...(dist.match.excludePatterns ?? []), ...base.incentive].map((p) => new RegExp(p, 'i'));
  const usable = (t) => !t.needsLive || live;
  const symbolTemplates = dist.replyTemplates.filter(usable);
  const phraseTemplates = dist.replyTemplates.filter((t) => usable(t) && !t.needsSymbol);
  const sorted = [...candidates].sort((a, b) => (Date.parse(b?.masa) || 0) - (Date.parse(a?.masa) || 0));
  const picked = [];
  const skipped = [];
  for (const c of sorted) {
    const url = String(c?.url ?? '');
    const skip = (reason) => skipped.push({ url, reason });
    const m = STATUS_URL.exec(url);
    const handle = handleOf(c?.pengarang);
    if (!m) { skip('not an x.com status url'); continue; }
    if (!handle || handle.toLowerCase() !== m[1].toLowerCase()) { skip('author does not match the url'); continue; }
    if (own.has(handle.toLowerCase())) { skip('excluded author'); continue; }
    if (seen.has(handle.toLowerCase())) { skip('author already has a reply'); continue; }
    const at = Date.parse(c?.masa);
    if (!Number.isFinite(at) || at > nowMs) { skip('no valid time'); continue; }
    if (nowMs - at > dist.maxAgeHours * 3600e3) { skip('older than maxAgeHours'); continue; }
    const text = String(c?.teks ?? '');
    const hit = exclude.find((r) => r.test(text));
    if (hit) { skip(`excluded topic: ${hit.source}`); continue; }
    const topic = matchPost(text, cfg, symbols);
    if (!topic.match) { skip('off topic'); continue; }
    if (picked.length >= dist.repliesPerDay) { skip('daily limit reached'); continue; }
    const pool = topic.by === 'symbol' ? symbolTemplates : phraseTemplates;
    if (!pool.length) { skip('no template usable'); continue; }
    const tpl = pool[picked.length % pool.length];
    const r = reply({ id: tpl.id, symbol: topic.symbol, live }, cfg);
    if (!r.ready) { skip(`reply held: ${r.errors.join('; ')}`); continue; }
    seen.add(handle.toLowerCase());
    picked.push({ target: url, author: handle, postedAt: c.masa, template: tpl.id, symbol: tpl.needsSymbol ? topic.symbol : null, text: r.text, length: r.length });
  }
  return { picked, skipped };
}

/** Authors already replied to, from docs/bip/log.json entries of kind reply. */
export function loggedAuthors(log) {
  return (log?.entries ?? []).filter((e) => e.kind === 'reply' && e.author).map((e) => e.author);
}

function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const live = argv.includes('--live');
  let out;
  if (argv[0] === 'reply') out = reply({ id: arg('--template'), symbol: arg('--symbol'), live });
  else if (argv[0] === 'telegram') out = telegram({ live });
  else if (argv[0] === 'telegram-others') out = telegramOthers({ now: arg('--now'), log: JSON.parse(readFileSync(join(ROOT, 'docs', 'bip', 'log.json'), 'utf8')) });
  else if (argv[0] === 'match') out = { ...matchPost(arg('--text') ?? '', settings(), (arg('--symbols') ?? '').split(',').filter(Boolean)), ready: true, errors: [] };
  else if (argv[0] === 'select') {
    const log = JSON.parse(readFileSync(join(ROOT, 'docs', 'bip', 'log.json'), 'utf8'));
    const seenAuthors = [...loggedAuthors(log), ...(arg('--seen') ?? '').split(',').filter(Boolean)];
    const candidates = JSON.parse(readFileSync(arg('--candidates'), 'utf8'));
    const symbols = (arg('--symbols') ?? '').split(',').filter(Boolean);
    out = { ...selectReplies(candidates, { now: arg('--now') ?? new Date().toISOString(), symbols, seenAuthors, live }), ready: true, errors: [] };
  }
  else throw new Error('usage: node scripts/bip/distribution.mjs reply --template <id> [--symbol S] [--live] | telegram [--live] | telegram-others [--now ISO] | match --text T --symbols A,B');
  console.log(JSON.stringify(out));
  return out.ready ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { process.exit(main(process.argv.slice(2))); } catch (e) { console.error(e.message); process.exit(2); }
}
