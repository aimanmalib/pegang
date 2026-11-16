// Knowledge snippets for Tanya Pegang (PRD 4.6.5): content/kb/*.md, each with a title, a source URL and keywords in a small
// front matter block. Search is plain word overlap; the snippets are few and short, so no index is needed.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface KbEntry {
  id: string;
  title: string;
  source: string;
  keywords: string[];
  body: string;
}

const FRONT = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/;

export function parseKb(id: string, text: string): KbEntry {
  const m = FRONT.exec(text);
  if (!m) throw new Error(`kb ${id}: missing front matter`);
  const meta: Record<string, string> = Object.fromEntries(
    m[1]!.split("\n").map((line) => {
      const i = line.indexOf(":");
      return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
    }),
  );
  const { title, source } = meta;
  if (!title || !source || !/^https:\/\//.test(source)) throw new Error(`kb ${id}: title and https source required`);
  const keywords = (meta.keywords ?? "").split(",").map((k: string) => k.trim().toLowerCase()).filter(Boolean);
  return { id, title, source, keywords, body: m[2]!.trim() };
}

export function loadKb(dir: string): KbEntry[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => parseKb(f.slice(0, -3), readFileSync(join(dir, f), "utf8")));
}

const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** Best `top` snippets for a query: keyword phrases found in the query count 3, title words 2, body words 1. */
export function searchKb(kb: KbEntry[], query: string, top: number): KbEntry[] {
  const q = query.toLowerCase();
  const qWords = new Set(words(q).filter((w) => w.length > 2));
  const scored = kb.map((e) => {
    let score = 0;
    for (const k of e.keywords) if (q.includes(k)) score += 3;
    for (const w of new Set(words(e.title))) if (qWords.has(w)) score += 2;
    for (const w of new Set(words(e.body))) if (qWords.has(w)) score += 1;
    return { e, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.e.id.localeCompare(b.e.id))
    .slice(0, top)
    .map((s) => s.e);
}
