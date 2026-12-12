// Paste-ready submission page (H7b, J2d). Fills the slots of docs/hantar/BORANG.md (one section per field of the final form, in
// form order) from the newest measurement files and writes one self-contained HTML page with a copy button per field.
// Usage: node scripts/hantar/fill.mjs [--video <file>] [--out <file.html>] [--json]
//   --out      written atomically (temporary file, then rename); without it the HTML goes to stdout
//   --video    path of the demo video file to attach to the submission post (shown as its own field)
//   --json     print {fields, missing, measuredAt, over} instead of HTML (the owner's details are masked)
// Numbers come only from evidence/measured/ (sepolia-audit-*.json, stats-*.json) and evidence/bip/holders-*.json (GeckoTerminal
// holder count), post URLs from config/bip.json, the repo-or-docs link from a check made at generation time, and the owner's
// legal name and Telegram handle from the owner's fact register (config/submission.json owner), into the page only.
// A slot with no value stays in braces and is listed in `missing`; nothing is guessed. Exit 1 while any field is unfilled or a
// post is too long for X.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { xLength } from '../bip/daily.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Splits BORANG.md into [title, body] pairs in document order (level-2 headings). */
export function sections(md) {
  return md
    .split(/^## /m)
    .slice(1)
    .map((part) => {
      const nl = part.indexOf('\n');
      return [part.slice(0, nl).trim(), part.slice(nl + 1).trim()];
    });
}

/**
 * The paste value of a section is its first paragraph, joined into one line; the rest is guidance for the person pasting.
 * A section that opens with a fenced block pastes the block as written, line breaks kept (a post with paragraphs).
 */
export function pasteValue(body) {
  const fenced = /^```[^\n]*\n([\s\S]*?)\n```[ \t]*(?:\n|$)/.exec(body);
  if (fenced) return { value: fenced[1].trim(), note: body.slice(fenced[0].length).trim() };
  const [first = '', ...rest] = body.split(/\n\s*\n/);
  return { value: first.replace(/\s*\n\s*/g, ' ').trim(), note: rest.join('\n\n').trim() };
}

/** Newest file in dir whose name starts with prefix and ends with .json (names carry a sortable UTC stamp). */
export function newest(dir, prefix) {
  const names = readdirSync(dir).filter((n) => n.startsWith(prefix) && n.endsWith('.json')).sort();
  return names.length ? join(dir, names[names.length - 1]) : null;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const group = (x) => (/^\d+$/.test(String(x)) ? Number(x).toLocaleString('en-US') : x);
const dayMonth = (iso) => {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};
const longDate = (iso) => {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

/** "sepolia-audit-20261208-1606.json" -> "2026-12-08T16:06:00Z" */
export function stampOf(file) {
  const m = /(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})?\.json$/.exec(file);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}Z` : null;
}

/** Posts with status sent and an X status URL, oldest first (sentAt, else the planned date). */
export function sentPosts(bip) {
  const sent = (bip?.posts ?? []).filter((p) => p.status === 'sent' && typeof p.url === 'string' && /\/status\/\d+/.test(p.url));
  return sent.sort((x, y) => String(x.sentAt ?? x.date).localeCompare(String(y.sentAt ?? y.date)));
}

/** The link a top-posts slot shows: for a thread, its last post (the one carrying the day's numbers), else the post itself. */
export function topUrl(post) {
  const last = Array.isArray(post?.threadUrls) ? post.threadUrls.at(-1) : null;
  return typeof last === 'string' && /\/status\/\d+/.test(last) ? last : post.url;
}

/**
 * Form boxes to tick: the options whose symbol (after aliases, form label -> engine symbol) the engine monitored that day.
 * Without a measured symbol list nothing is ticked and the slot stays missing.
 */
export function tickedStocks(options, aliases, symbols) {
  if (!Array.isArray(symbols) || !symbols.length) return null;
  const have = new Set(symbols);
  return (options ?? []).filter((o) => have.has(aliases?.[o] ?? o));
}

/** Slot values from the measurement objects. Unknown or absent values are left out (the slot stays visible). */
export function slotValues({ audit, auditAt, stats, holders, bip, submission = {}, owner = {}, repoOrDocs = null, socials = null }) {
  const v = {};
  const put = (k, x) => {
    if (x !== undefined && x !== null && x !== '') v[k] = String(x);
  };
  if (audit) {
    if (auditAt) v.audit_date = longDate(auditAt);
    put('audit_block', audit.toBlock == null ? null : group(audit.toBlock));
    put('distinct_users', audit.distinctUsers);
    put('agent_notices', audit.notices);
    put('passes', audit.passes);
    put('followers', audit.followers);
  }
  if (stats) {
    put('tokens', stats.tokensMonitored);
    put('notices', stats.notices);
    put('distributions', stats.distributions);
    put('ratio_changes', stats.ratioChanges);
    put('lookups_7d', stats.usage7d?.wallet_lookups);
    put('api_7d', stats.usage7d?.v1_calls_program);
    put('skill_7d', stats.usage7d?.skill_fetches);
    put('mcp_7d', stats.usage7d?.mcp_calls);
    const ticked = tickedStocks(submission.stockOptions, submission.stockAliases, stats.symbols);
    if (ticked?.length) v.stocks_ticked = ticked.join(', ');
  }
  const nvda = holders?.tokens?.NVDAc;
  if (Number.isInteger(nvda?.holders) && (nvda.lastUpdated ?? holders.measuredAt)) {
    v.nvda_holders = group(nvda.holders);
    v.nvda_holders_date = dayMonth(nvda.lastUpdated ?? holders.measuredAt);
  }
  put('repo_or_docs', repoOrDocs);
  put('socials', socials);
  const sent = sentPosts(bip);
  if (sent.length) v.post_urls = sent.map((p) => p.url).join('\n');
  const top = sent.filter((p) => p.url !== bip?.submissionPost?.url).reverse().slice(0, submission.topPosts ?? 3);
  if (top.length) v.top_posts = top.map(topUrl).join('\n');
  put('submission_post_url', bip?.submissionPost?.url);
  put('bankr_catalog', bankrCatalog(bip?.bankrSkill));
  for (const [k, x] of Object.entries(owner)) put(k, x);
  return v;
}

/**
 * The Bankr catalog sentence (BK3): bankrSkill.formText for the PR state, {url} = prUrl. Only open and merged have a sentence;
 * any other state, or no PR URL, gives null (the slot stays missing), so the form never claims more than the PR shows.
 */
export function bankrCatalog(skill) {
  const text = skill?.formText?.[skill?.state];
  if (!['open', 'merged'].includes(skill?.state) || typeof text !== 'string' || typeof skill?.prUrl !== 'string') return null;
  return text.replaceAll('{url}', skill.prUrl);
}

/**
 * The "GitHub repo or technical docs" value: the repo URL only while the repo is PUBLIC; otherwise the first docs link that
 * answered HTTP 200. Nothing usable = null (the slot stays missing and the page exits 1).
 */
export function chooseRepoOrDocs(visibility, repoUrl, docs) {
  if (visibility === 'PUBLIC' && repoUrl) return repoUrl;
  return (docs ?? []).find((d) => d.status === 200)?.url ?? null;
}

/** The "Project socials" value: the configured links, plus the repo URL only while the repo is PUBLIC. No links = null. */
export function chooseSocials(visibility, spec, repoUrl) {
  const links = [...(spec?.links ?? [])];
  if (visibility === 'PUBLIC' && repoUrl) links.push(repoUrl);
  return links.length ? links.join(spec?.separator ?? ' · ') : null;
}

/** Both link slots from one visibility check (checkRepoOrDocs), so the page never shows the repo in one field and hides it in another. */
export function linkValues(link, submission) {
  const repo = submission?.repoOrDocs?.repo;
  return { repoOrDocs: link?.value ?? null, socials: chooseSocials(link?.visibility ?? null, submission?.socials, repo ? `https://github.com/${repo}` : null) };
}

/** Reads the repo visibility with gh and each docs link status with curl (header x-pegang-measure, so usage counts leave it out). */
export function checkRepoOrDocs(spec, run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000 })) {
  if (!spec?.repo) return { value: null, visibility: null, docs: [] };
  let visibility = null;
  try {
    visibility = run('gh', ['repo', 'view', spec.repo, '--json', 'visibility', '-q', '.visibility']).trim();
  } catch {
    /* unknown visibility counts as not public */
  }
  const docs = (spec.docsLinks ?? []).map((url) => {
    let status = 0;
    try {
      status = Number(run('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '-H', 'x-pegang-measure: 1', '--max-time', '15', url]).trim());
    } catch {
      /* unreachable = not usable */
    }
    return { url, status };
  });
  return { value: chooseRepoOrDocs(visibility, `https://github.com/${spec.repo}`, docs), visibility, docs };
}

/**
 * The owner's details for the page, read from the fact register by command (config/submission.json owner: {slot: {fakta: [id,
 * key], prefix}}; one record with 'nilai' from --json). A value that cannot be read stays absent; nothing is printed or written anywhere but the page.
 */
export function ownerValues(spec, run = (args) => execFileSync('fakta', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })) {
  const out = {};
  for (const [slot, { fakta, prefix = '' }] of Object.entries(spec ?? {})) {
    try {
      const rows = JSON.parse(run(['dapat', ...fakta, '--json']));
      const value = Array.isArray(rows) && rows.length === 1 && typeof rows[0]?.nilai === 'string' ? rows[0].nilai.trim() : '';
      if (value && !value.includes('\n')) out[slot] = value.startsWith(prefix) ? value : prefix + value;
    } catch {
      /* not readable here: the slot stays missing and the page says so */
    }
  }
  return out;
}

/** Replaces {slot} with its value; returns the text and the slots that had no value. */
export function fill(text, values) {
  const missing = [];
  const out = text.replace(/\{([a-z0-9_]+)\}/g, (m, k) => {
    if (values[k] != null) return values[k];
    if (!missing.includes(k)) missing.push(k);
    return m;
  });
  return { text: out, missing };
}

/**
 * Core metrics order (PH8 T2): use from outside comes before the chain line, and the chain line is still there, so a zero on chain
 * is stated, never dropped. Returns the problems (empty = ordered as reviewed).
 */
export function metricsOrderProblems(value) {
  const lines = String(value).split('\n');
  const outside = lines.findIndex((l) => l.startsWith('- Use from outside'));
  const chain = lines.findIndex((l) => l.startsWith('- On chain'));
  const problems = [];
  if (outside < 0) problems.push('no line on use from outside');
  if (chain < 0) problems.push('no chain line (a zero on chain must stay stated)');
  if (outside >= 0 && chain >= 0 && outside > chain) problems.push('use from outside comes after the chain line');
  return problems;
}

/** Fields measured as an X post (links weigh rules.urlChars, limit rules.maxChars, same count as scripts/bip/daily.mjs). */
export const X_FIELDS = ['Submission post'];

/** X-weighted length of a post field against the bip.json rules; over = true when it does not fit. */
export function xCheck(value, rules) {
  const length = xLength(value, rules);
  return { length, max: rules.maxChars, over: length > rules.maxChars };
}

/** Marker for a field that is left blank on purpose (an optional form field). */
export const EMPTY = '(empty)';

/** One field per BORANG.md section, in order. A field with no value that is not marked (empty) counts as missing. */
export function build(md, values, rules = null) {
  const fields = [];
  const missing = [];
  for (const [title, body] of sections(md)) {
    const { value, note } = pasteValue(body);
    const f = fill(value === EMPTY ? '' : value, values);
    if (!f.text && value !== EMPTY) f.missing.push(title);
    for (const k of f.missing) if (!missing.includes(k)) missing.push(k);
    const field = { title, value: f.text, note, missing: f.missing };
    if (rules && X_FIELDS.includes(title)) field.x = xCheck(f.text, rules);
    fields.push(field);
  }
  return { fields, missing };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** One page, no storage, copy through a temporary textarea and execCommand (works from a local file). */
export function html({ fields, missing, measuredAt }) {
  const rows = fields
    .map(
      (f, i) => `<section><h2>${esc(f.title)}</h2><pre id="f${i}">${esc(f.value)}</pre>` +
        `<button type="button" data-f="f${i}">Copy</button>` +
        (f.x
          ? `<span class="n">${f.x.length} of ${f.x.max} characters as X counts them (each link counts as one short link)</span>` +
            (f.x.over ? `<p class="w">Too long for X: ${f.x.length} &gt; ${f.x.max}. Shorten it in BORANG.md before posting.</p>` : '')
          : `<span class="n">${f.value.length} characters</span>`) +
        (f.missing.length ? `<p class="w">Not measured yet: ${f.missing.map(esc).join(', ')}</p>` : '') +
        (f.note ? `<p class="g">${esc(f.note).replace(/\n/g, '<br>')}</p>` : '') + '</section>',
    )
    .join('\n');
  const when = Object.entries(measuredAt).map(([k, t]) => `${esc(k)} ${esc(t ?? 'none')}`).join(' · ');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Pegang: submission fields</title>
<style>
body{font:16px/1.5 system-ui,sans-serif;margin:0 auto;max-width:46rem;padding:1rem;color:#181818;background:#fffcf6}
section{border:1px solid #e3e1db;border-radius:8px;padding:.75rem 1rem;margin:1rem 0}
h1{font-size:1.5rem}h2{font-size:1.05rem;margin:.25rem 0}
pre{white-space:pre-wrap;word-break:break-word;background:#fff;border:1px solid #e3e1db;padding:.5rem;margin:.5rem 0}
button{font:inherit;background:#ff2f00;color:#fff;border:0;border-radius:6px;padding:.35rem .9rem;cursor:pointer}
.n{margin-left:.75rem;color:#555;font-size:.9rem}.g{color:#444;font-size:.92rem}.w{color:#9a1c00;font-weight:600}
</style></head><body>
<h1>Pegang: submission fields</h1>
<p>Measured: ${when}</p>
${missing.length ? `<p class="w">Slots without a measured value: ${missing.map(esc).join(', ')}</p>` : ''}
${rows}
<script>
document.addEventListener('click',function(e){var b=e.target.closest('button[data-f]');if(!b)return;
var t=document.createElement('textarea');t.value=document.getElementById(b.dataset.f).textContent;document.body.appendChild(t);
t.select();var ok=document.execCommand('copy');document.body.removeChild(t);b.textContent=ok?'Copied':'Select and copy';});
</script>
</body></html>
`;
}

function main(argv) {
  const arg = (k) => {
    const i = argv.indexOf(k);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const md = readFileSync(join(ROOT, 'docs/hantar/BORANG.md'), 'utf8');
  const dir = join(ROOT, 'evidence/measured');
  const auditFile = newest(dir, 'sepolia-audit-');
  const statsFile = newest(dir, 'stats-');
  const audit = auditFile ? JSON.parse(readFileSync(auditFile, 'utf8')) : null;
  const stats = statsFile ? JSON.parse(readFileSync(statsFile, 'utf8')) : null;
  const holdersFile = newest(join(ROOT, 'evidence/bip'), 'holders-');
  const holders = holdersFile ? JSON.parse(readFileSync(holdersFile, 'utf8')) : null;
  const bip = JSON.parse(readFileSync(join(ROOT, 'config/bip.json'), 'utf8'));
  const submission = JSON.parse(readFileSync(join(ROOT, 'config/submission.json'), 'utf8'));
  const owner = ownerValues(submission.owner);
  const auditAt = auditFile ? stampOf(auditFile) : null;
  const link = checkRepoOrDocs(submission.repoOrDocs);
  console.error(`fill.mjs: repo ${link.visibility ?? 'unknown'}; docs ${link.docs.map((d) => `${d.url} ${d.status}`).join(', ') || 'none'} -> ${link.value ?? 'none'}`);
  const values = slotValues({ audit, auditAt, stats, holders, bip, submission, owner, ...linkValues(link, submission) });
  const { fields, missing } = build(md, values, bip.rules);
  const over = fields.filter((f) => f.x?.over).map((f) => `${f.title} ${f.x.length} > ${f.x.max}`);
  if (over.length) console.error(`fill.mjs: too long for X: ${over.join('; ')}`);
  const video = arg('--video');
  if (video) fields.push({ title: 'Video file to attach to the submission post', value: video, note: '', missing: [] });
  const measuredAt = { 'Base Sepolia audit': auditAt, 'site stats': stats?.at ?? null, 'NVDAc holders': holders?.measuredAt ?? null };
  const order = metricsOrderProblems(fields.find((f) => f.title === 'Core metrics and analytics source')?.value ?? '');
  if (order.length) console.error(`fill.mjs: Core metrics order: ${order.join('; ')}`);
  const rc = over.length || missing.length || order.length ? 1 : 0;
  if (missing.length) console.error(`fill.mjs: unfilled: ${missing.join(', ')}`);
  if (argv.includes('--json')) {
    const masked = new Set(Object.values(owner));
    const shown = fields.map((f) => ({ ...f, value: [...masked].reduce((t, x) => t.split(x).join('(private)'), f.value) }));
    console.log(JSON.stringify({ fields: shown, missing, measuredAt, over }, null, 1));
    return rc;
  }
  const page = html({ fields, missing, measuredAt });
  const out = arg('--out');
  if (!out) process.stdout.write(page);
  else {
    const tmp = `${out}.tmp-${process.pid}`;
    writeFileSync(tmp, page);
    renameSync(tmp, out);
    console.error(`fill.mjs: wrote ${out} (missing: ${missing.join(', ') || 'none'})`);
  }
  return rc;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv.slice(2));
