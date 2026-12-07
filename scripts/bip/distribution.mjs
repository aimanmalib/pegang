// Distribution text (KP25, KP31): fills a reply template from config/bip.json distribution and checks it, and checks the one
// community message. The hand lane posts only text this prints with ready: true; nothing here sends anything.
// Usage: node scripts/bip/distribution.mjs reply --template <id> [--symbol <SYMBOL>] [--live]
//        node scripts/bip/distribution.mjs telegram [--live]
//        node scripts/bip/distribution.mjs match --text <post text> --symbols <A,B,...>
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

/** Whether a candidate post is on topic: a match phrase, or a monitored symbol as a whole word (symbols come from the engine). */
export function matchPost(text, { dist } = settings(), symbols = []) {
  const lower = String(text).toLowerCase();
  const phrase = dist.match.phrases.find((p) => lower.includes(p.toLowerCase()));
  if (phrase) return { match: true, by: 'phrase', phrase };
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const symbol = symbols.find((s) => new RegExp(`(^|[^\\w$])\\$?${esc(s)}(?![\\w])`).test(String(text)));
  return symbol ? { match: true, by: 'symbol', symbol } : { match: false };
}

function main(argv) {
  const arg = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const live = argv.includes('--live');
  let out;
  if (argv[0] === 'reply') out = reply({ id: arg('--template'), symbol: arg('--symbol'), live });
  else if (argv[0] === 'telegram') out = telegram({ live });
  else if (argv[0] === 'match') out = { ...matchPost(arg('--text') ?? '', settings(), (arg('--symbols') ?? '').split(',').filter(Boolean)), ready: true, errors: [] };
  else throw new Error('usage: node scripts/bip/distribution.mjs reply --template <id> [--symbol S] [--live] | telegram [--live] | match --text T --symbols A,B');
  console.log(JSON.stringify(out));
  return out.ready ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { process.exit(main(process.argv.slice(2))); } catch (e) { console.error(e.message); process.exit(2); }
}
