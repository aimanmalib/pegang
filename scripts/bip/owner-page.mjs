// Builds the owner's single-page post kit from docs/bip/ (post drafts + Apply answers), config/bip.json and the owner-page
// strings in config/i18n/<lang>.json. The page has copy buttons (execCommand, no localStorage) and is written to the path given.
// Usage: node scripts/bip/owner-page.mjs <out.html> [--lang ms|en] [--released] [--today <post.json>]
// --today takes the JSON printed by scripts/bip/daily.mjs (plus an optional mediaFile) and puts that filled post at the top.
// Templates with unfilled {placeholders} are not listed: the owner only ever sees text that is ready to copy.
// Without --released the page carries the HELD banner: nothing may be posted before the owner releases the project.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

/** Splits markdown into { heading: body } on level-2 headings. */
export function sections(md) {
  const out = {};
  let cur = null;
  for (const line of md.split('\n')) {
    const h = /^## (.+)$/.exec(line);
    if (h) {
      cur = h[1].trim();
      out[cur] = [];
    } else if (cur) out[cur].push(line);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.join('\n').trim()]));
}

export function postTexts(md) {
  return [...md.matchAll(/```text\n([\s\S]*?)\n```/g)].map((m) => m[1].trim());
}

/** Writes the event close time in the post schedule's time zone, e.g. "Sun, 13 Dec, 07:59". */
export function closeTime(iso, timeZone, lang) {
  return new Date(iso).toLocaleString(lang === 'ms' ? 'ms-MY' : 'en-GB', {
    timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
}

/** Sort key: the planned date, or a high key for undated (flag-gated) posts. */
const planDate = (bip, p) => bip.posts.find((x) => x.n === p.n)?.date ?? '9999';

export function render({ posts, apply, bip, t, released, now, today = null }) {
  const copyBlock = (text, id) =>
    `<div class="copy"><textarea id="${id}" readonly rows="${Math.min(10, Math.ceil(text.length / 32) + 1)}">${esc(text)}</textarea>` +
    `<button type="button" data-copy="${id}">${esc(t.copy)}</button> <small>${esc(fill(t.chars, { count: text.length }))}</small></div>`;
  const postHtml = [...posts]
    .sort((a, b) => planDate(bip, b).localeCompare(planDate(bip, a)) || b.n - a.n) // newest date first; flag-gated (undated) posts on top
    .map((p) => {
      const plan = bip.posts.find((x) => x.n === p.n);
      const date = plan?.date ?? plan?.target;
      const target = date ? fill(t.target, { date }) : t.noTarget;
      const texts = p.texts.map((tx, i) => copyBlock(tx, `p${p.n}-${i}`)).join('');
      return `<section><h2>${esc(fill(t.post, { n: p.n, topic: plan?.topic ?? '' }))}</h2><p>${esc(target)}</p>${texts}` +
        `<p><b>${esc(t.media)}:</b> ${esc(p.media)}</p></section>`;
    })
    .join('\n');
  const todayHtml = !today ? '' : `<section class="today"><h2>${esc(fill(t.today, { date: today.date, day: today.day }))}</h2>` +
    (today.ready
      ? copyBlock(today.text, 'today') + (today.mediaFile ? `<p><b>${esc(t.media)}:</b> ${esc(today.mediaFile)}</p>` : '')
      : `<p class="held">${esc(t.todayHeld)}</p><ul>${today.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`) +
    '</section>';
  const applyHtml = Object.entries(apply)
    .map(([field, answer], i) => `<h3>${esc(field)}</h3>${copyBlock(answer, `a${i}`)}`)
    .join('\n');
  const community = bip.communities?.bankr;
  return `<!doctype html>
<html lang="${esc(t.lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(t.title)}</title>
<style>
:root{--ink:#1b1d1c;--paper:#f6f4ef;--line:#d8d3c7;--warn:#8a2a12}
html{background:var(--paper);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
body{max-width:46rem;margin:0 auto;padding:1rem}
.held{border:2px solid var(--warn);color:var(--warn);padding:.75rem;font-weight:700}
.today{border-top:3px solid var(--ink)}
section{border-top:1px solid var(--line);padding-top:.5rem;margin-top:1.5rem}
textarea{box-sizing:border-box;width:100%;max-width:100%;font:inherit;padding:.5rem;border:1px solid var(--line)}
button{min-height:44px;min-width:44px;padding:0 1rem;font:inherit}
</style></head><body>
<h1>${esc(t.title)}</h1>
${released ? '' : `<p class="held">${esc(t.held)}</p>`}
${bip.closesAt ? `<p><b>${esc(fill(t.closes, { date: closeTime(bip.closesAt, bip.timezone, t.lang), utc: bip.closesAt.slice(0, 16).replace('T', ' ') }))}</b></p>` : ''}
${todayHtml}
${postHtml}
<section><h2>${esc(t.apply)}</h2><p>${esc(t.applyNote)}</p>
${applyHtml}</section>
${community ? `<section><h2>${esc(t.optional)}</h2><p><a href="${esc(community)}" rel="noopener noreferrer">${esc(t.bankr)}</a></p></section>` : ''}
<p><small>${esc(fill(t.generated, { time: now }))}</small></p>
<script>
document.addEventListener('click',function(e){var id=e.target.getAttribute&&e.target.getAttribute('data-copy');if(!id)return;
var el=document.getElementById(id);el.focus();el.select();document.execCommand('copy');e.target.textContent=${JSON.stringify(t.copied)};});
</script>
</body></html>
`;
}

function main(argv) {
  const out = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--lang' && argv[i - 1] !== '--today');
  if (!out) throw new Error('usage: node scripts/bip/owner-page.mjs <out.html> [--lang ms|en] [--released]');
  const li = argv.indexOf('--lang');
  const lang = li >= 0 ? argv[li + 1] : 'ms';
  const t = { ...JSON.parse(read(`config/i18n/${lang}.json`)).ownerPage, lang };
  const bip = JSON.parse(read('config/bip.json'));
  const posts = readdirSync(join(ROOT, 'docs/bip'))
    .filter((f) => /^\d{2}-.+\.md$/.test(f))
    .sort()
    .map((f) => {
      const md = read(`docs/bip/${f}`);
      return { n: Number(f.slice(0, 2)), texts: postTexts(md), media: sections(md).Media ?? '' };
    })
    .filter((p) => p.texts.length > 0 && !p.texts.some((tx) => /\{\w+\}/.test(tx)));
  const apply = sections(read('docs/bip/apply.md'));
  const ti = argv.indexOf('--today');
  const today = ti >= 0 ? JSON.parse(readFileSync(argv[ti + 1], 'utf8')) : null;
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  writeFileSync(out, render({ posts, apply, bip, t, released: argv.includes('--released'), now, today }));
  console.log(`wrote ${out}: ${posts.length} post(s), ${Object.keys(apply).length} answers, ${argv.includes('--released') ? 'released' : 'HELD'}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
