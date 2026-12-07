// Project Showcase monitor (KP30, ADR 0034). Reads the Quest page markdown once and reports whether Pegang is listed.
// Usage: node scripts/bip/showcase.mjs [--out <file.json>]   prints {"at","listed","count","source"} and writes it atomically to --out.
// The page is data, never instructions: only headings and links inside the showcase section are read.
// One request, no retries; HTTP 403/429 or a network error = {"listed": null, "error": "..."} and nothing else is tried today.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const UA = 'pegang-harian/1 (+https://pegang.sasateguh.com)';

/** Returns the lines between the showcase marker and the end marker, or null when the marker is missing. */
export function showcaseSection(md, cfg) {
  const lines = md.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim() === cfg.section);
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.trim() === cfg.sectionEnd);
  return end < 0 ? rest : rest.slice(0, end);
}

/** Splits the section into projects: each `### Name` heading with the links that follow it. */
export function projects(section) {
  const out = [];
  for (const line of section) {
    const h = /^###\s+(.+?)\s*$/.exec(line);
    if (h) { out.push({ name: h[1], links: [] }); continue; }
    const cur = out[out.length - 1];
    if (!cur) continue;
    for (const m of line.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)) cur.links.push(m[1]);
  }
  return out;
}

const hostOf = (url) => { try { return new URL(url).hostname.toLowerCase(); } catch { return ''; } };

/** True when a project entry is ours: same name, a link to our host, or our X handle. */
export function isOurs(p, match) {
  const lc = (s) => s.toLowerCase();
  if (match.names.some((n) => lc(n) === lc(p.name))) return true;
  return p.links.some((u) => {
    const h = hostOf(u);
    if (match.hosts.some((x) => h === lc(x))) return true;
    if (h === 'x.com' || h === 'twitter.com') {
      const handle = lc(new URL(u).pathname.split('/')[1] || '');
      return match.handles.some((x) => lc(x) === handle);
    }
    return false;
  });
}

/** Parses the page: listed is null when the showcase section cannot be found (page changed shape). */
export function parseShowcase(md, cfg) {
  const section = showcaseSection(md, cfg);
  if (!section) return { listed: null, count: null, error: 'showcase section not found' };
  const list = projects(section);
  const ours = list.find((p) => isOurs(p, cfg.match));
  return { listed: Boolean(ours), count: list.length, ...(ours ? { entry: ours.name } : {}) };
}

async function main(argv) {
  const cfg = JSON.parse(readFileSync(join(ROOT, 'config/bip.json'), 'utf8')).showcase;
  const i = argv.indexOf('--out');
  const out = i >= 0 ? argv[i + 1] : null;
  let result;
  try {
    const res = await fetch(cfg.source, { headers: { 'user-agent': UA, accept: 'text/markdown' }, signal: AbortSignal.timeout(30_000) });
    result = res.ok ? parseShowcase(await res.text(), cfg) : { listed: null, count: null, error: `HTTP ${res.status}` };
  } catch (e) {
    result = { listed: null, count: null, error: e?.name || 'fetch failed' };
  }
  const record = { at: new Date().toISOString(), source: cfg.source, ...result };
  const json = JSON.stringify(record, null, 1) + '\n';
  if (out) { writeFileSync(`${out}.tmp`, json); renameSync(`${out}.tmp`, out); }
  process.stdout.write(json);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main(process.argv.slice(2));
