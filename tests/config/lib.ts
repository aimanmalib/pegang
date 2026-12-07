import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));

export function readJson<T = unknown>(rel: string): T {
  return JSON.parse(readFileSync(join(ROOT, rel), "utf8")) as T;
}

const isPrimitive = (v: unknown): boolean => v === null || typeof v !== "object";

/**
 * Flatten nested objects and arrays into dotted keys: {a:{b:"x"}} -> {"a.b":"x"};
 * {a:[{b:"x"}]} -> {"a.0.b":"x"}. An array of primitives stays one key, joined by spaces.
 * Keys starting with "$" are comments and skipped.
 */
export function flatten(obj: unknown, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  const key = (k: string | number): string => (prefix ? `${prefix}.${k}` : String(k));
  if (Array.isArray(obj)) {
    if (obj.every(isPrimitive)) {
      out[prefix] = obj.join(" ");
      return out;
    }
    obj.forEach((v, i) => Object.assign(out, flatten(v, key(i))));
    return out;
  }
  if (obj !== null && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      if (k.startsWith("$")) continue;
      Object.assign(out, flatten(v, key(k)));
    }
    return out;
  }
  out[prefix] = String(obj);
  return out;
}

/** Placeholder names like {symbol} or {{count}} in a string, sorted. */
export function placeholders(s: string): string[] {
  return [...s.matchAll(/\{\{?\s*([a-zA-Z0-9_]+)\s*\}?\}/g)].map((m) => m[1] ?? "").sort();
}

export interface LanguageRules {
  forbiddenPhrases: string[];
  forbiddenPhraseExemptKeyPrefixes: string[];
  forbiddenPhraseScan: string[];
  aiMentionPatterns: string[];
  aiMentionExtraScan: string[];
}

export interface Hit {
  file: string;
  key: string;
  phrase: string;
}

/** Find forbidden phrases in a flat key/value map, skipping exempt key prefixes. Case-insensitive. */
export function findInEntries(file: string, entries: Record<string, string>, rules: LanguageRules): Hit[] {
  const hits: Hit[] = [];
  for (const [key, value] of Object.entries(entries)) {
    if (rules.forbiddenPhraseExemptKeyPrefixes.some((p) => key.startsWith(p))) continue;
    const lower = value.toLowerCase();
    for (const phrase of rules.forbiddenPhrases) {
      if (lower.includes(phrase.toLowerCase())) hits.push({ file, key, phrase });
    }
  }
  return hits;
}

const TEXT_EXT = new Set([".json", ".md", ".txt", ".html", ".svg"]);

function listFiles(abs: string): string[] {
  if (!existsSync(abs)) return [];
  if (statSync(abs).isFile()) return [abs];
  return readdirSync(abs, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? listFiles(join(abs, d.name)) : TEXT_EXT.has(extname(d.name)) ? [join(abs, d.name)] : [],
  );
}

/** Scan every configured path (language files, templates, posts). Missing paths are skipped. */
export function scanForbidden(rules: LanguageRules): Hit[] {
  return rules.forbiddenPhraseScan.flatMap((rel) =>
    listFiles(join(ROOT, rel)).flatMap((abs) => {
      const file = relative(ROOT, abs);
      const text = readFileSync(abs, "utf8");
      const entries = extname(abs) === ".json" ? flatten(JSON.parse(text)) : { "": text };
      return findInEntries(file, entries, rules);
    }),
  );
}

export interface PatternHit {
  file: string;
  pattern: string;
  text: string;
}

/** Regex hits (case-insensitive, multiline) in one text; `file` is only a label. */
export function findPatterns(file: string, text: string, patterns: string[]): PatternHit[] {
  return patterns.flatMap((p) => {
    const m = new RegExp(p, "im").exec(text);
    return m ? [{ file, pattern: p, text: m[0] }] : [];
  });
}

/** D366: scan the public paths (forbiddenPhraseScan + aiMentionExtraScan) for mentions of how the project was built. */
export function scanAiMentions(rules: LanguageRules): PatternHit[] {
  return [...rules.forbiddenPhraseScan, ...rules.aiMentionExtraScan].flatMap((rel) =>
    listFiles(join(ROOT, rel)).flatMap((abs) => findPatterns(relative(ROOT, abs), readFileSync(abs, "utf8"), rules.aiMentionPatterns)),
  );
}
