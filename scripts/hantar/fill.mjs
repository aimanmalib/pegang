// Paste-ready submission page (H7b). Fills the slots of docs/hantar/BORANG.md from the newest measurement files and writes one
// self-contained HTML page with a copy button per field.
// Usage: node scripts/hantar/fill.mjs [--version S|A|B] [--video <file>] [--out <file.html>] [--json]
//   --version  traction and limitations version to include (default: the one BORANG.md marks with "**Use version X**")
//   --out      written atomically (temporary file, then rename); without it the HTML goes to stdout
//   --video    path of the demo video file to attach to the submission post (shown as its own field)
//   --json     print {version, fields, missing, measuredAt} instead of HTML
// Numbers come only from evidence/measured/ (sepolia-audit-*.json, stats-*.json) and published post URLs from config/bip.json.
// A slot with no measured value stays in braces and is listed in `missing`; nothing is guessed.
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

/** The version BORANG.md marks for use, or null. */
export function markedVersion(md) {
  return /\*\*Use version ([ABS])\*\*/.exec(md)?.[1] ?? null;
}

/** Newest file in dir whose name starts with prefix and ends with .json (names carry a sortable UTC stamp). */
export function newest(dir, prefix) {
  const names = readdirSync(dir).filter((n) => n.startsWith(prefix) && n.endsWith('.json')).sort();
  return names.length ? join(dir, names[names.length - 1]) : null;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (iso) => {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
};

/** "sepolia-audit-20261208-1606.json" -> "2026-12-08T16:06:00Z" */
export function stampOf(file) {
  const m = /(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})?\.json$/.exec(file);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}Z` : null;
}

/** Slot values from the measurement objects. Unknown or absent values are left out (the slot stays visible). */
export function slotValues({ audit, auditAt, stats, bip }) {
  const v = {};
  if (audit) {
    if (auditAt) v.audit_date = longDate(auditAt);
    v.audit_block = String(audit.toBlock);
    v.distinct_users = String(audit.distinctUsers);
    v.agent_notices = String(audit.notices);
  }
  if (stats) {
    if (stats.tokensMonitored != null) v.tokens = String(stats.tokensMonitored);
    if (stats.notices != null) v.notices = String(stats.notices);
  }
  const sent = (bip?.posts ?? []).filter((p) => p.status === 'sent' && typeof p.url === 'string' && /\/status\/\d+/.test(p.url));
  sent.sort((a, b) => String(a.sentAt ?? a.date).localeCompare(String(b.sentAt ?? b.date)));
  if (sent.length) v.post_urls = sent.map((p) => p.url).join('\n');
  return v;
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

/** Fields measured as an X post (links weigh rules.urlChars, limit rules.maxChars, same count as scripts/bip/daily.mjs). */
export const X_FIELDS = ['Submission post'];

/** X-weighted length of a post field against the bip.json rules; over = true when it does not fit. */
export function xCheck(value, rules) {
  const length = xLength(value, rules);
  return { length, max: rules.maxChars, over: length > rules.maxChars };
}

/** Fields for one version: every section except the traction and limitations of other versions. */
export function build(md, values, version, rules = null) {
  const fields = [];
  const missing = [];
  for (const [title, body] of sections(md)) {
    const v = /^(Traction|Limitations), version ([ABS])\b/.exec(title);
    if (v && v[2] !== version) continue;
    const { value, note } = pasteValue(body);
    const f = fill(value, values);
    for (const k of f.missing) if (!missing.includes(k)) missing.push(k);
    const field = { title: v ? v[1] : title, value: f.text, note, missing: f.missing };
    if (rules && X_FIELDS.includes(title)) field.x = xCheck(f.text, rules);
    fields.push(field);
  }
  return { fields, missing };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** One page, no storage, copy through a temporary textarea and execCommand (works from a local file). */
export function html({ fields, missing, version, measuredAt }) {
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
<h1>Pegang: submission fields (version ${esc(version)})</h1>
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
  const version = arg('--version') ?? markedVersion(md);
  if (!['A', 'B', 'S'].includes(version ?? '')) {
    console.error('fill.mjs: no version (pass --version S|A|B or mark one in BORANG.md)');
    return 2;
  }
  const dir = join(ROOT, 'evidence/measured');
  const auditFile = newest(dir, 'sepolia-audit-');
  const statsFile = newest(dir, 'stats-');
  const audit = auditFile ? JSON.parse(readFileSync(auditFile, 'utf8')) : null;
  const stats = statsFile ? JSON.parse(readFileSync(statsFile, 'utf8')) : null;
  const bip = JSON.parse(readFileSync(join(ROOT, 'config/bip.json'), 'utf8'));
  const auditAt = auditFile ? stampOf(auditFile) : null;
  const values = slotValues({ audit, auditAt, stats, bip });
  const { fields, missing } = build(md, values, version, bip.rules);
  const over = fields.filter((f) => f.x?.over).map((f) => `${f.title} ${f.x.length} > ${f.x.max}`);
  if (over.length) console.error(`fill.mjs: too long for X: ${over.join('; ')}`);
  const video = arg('--video');
  if (video) fields.splice(1, 0, { title: 'Video file to attach', value: video, note: '', missing: [] });
  const measuredAt = { 'Base Sepolia audit': auditAt, 'site stats': stats?.at ?? null };
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ version, fields, missing, measuredAt, over }, null, 1));
    return over.length ? 1 : 0;
  }
  const page = html({ fields, missing, version, measuredAt });
  const out = arg('--out');
  if (!out) process.stdout.write(page);
  else {
    const tmp = `${out}.tmp-${process.pid}`;
    writeFileSync(tmp, page);
    renameSync(tmp, out);
    console.error(`fill.mjs: wrote ${out} (version ${version}, missing: ${missing.join(', ') || 'none'})`);
  }
  return over.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv.slice(2));
