// Helpers for checking build-in-public post drafts in docs/bip/.

export interface BipRules {
  maxChars: number;
  maxThread: number;
  requiredTags: string[];
  dayPrefix: string;
  numberLocale: string;
}

export interface Fact {
  text: string;
  source: string;
  path: string;
  format: string;
}

export interface ParsedPost {
  /** One entry per post in the thread, from ```text fences. */
  texts: string[];
  facts: Fact[];
}

export function parsePost(md: string): ParsedPost {
  const texts = [...md.matchAll(/```text\n([\s\S]*?)\n```/g)].map((m) => (m[1] ?? "").trim());
  const factsBlock = /```json\n([\s\S]*?)\n```/.exec(md)?.[1];
  const facts = factsBlock ? (JSON.parse(factsBlock) as Fact[]) : [];
  return { texts, facts };
}

/** Problems with a post thread under the rules from config/bip.json; empty = fine. */
export function checkPost(texts: string[], rules: BipRules): string[] {
  const problems: string[] = [];
  if (texts.length === 0) problems.push("no post text");
  if (texts.length > rules.maxThread) problems.push(`thread has ${texts.length} posts (max ${rules.maxThread})`);
  texts.forEach((t, i) => {
    if (t.length > rules.maxChars) problems.push(`post ${i + 1} has ${t.length} characters (max ${rules.maxChars})`);
  });
  const first = texts[0] ?? "";
  if (texts.length > 0 && !first.startsWith(rules.dayPrefix)) problems.push(`first post must start with "${rules.dayPrefix}"`);
  const all = texts.join("\n");
  for (const tag of rules.requiredTags) if (texts.length > 0 && !all.includes(tag)) problems.push(`missing ${tag}`);
  return problems;
}

export function resolvePath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object" || !(part in cur)) throw new Error(`path ${path} not found at ${part}`);
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

const WAD = 10n ** 18n;

/** Writes a recorded value the way a post shows it. */
export function formatFact(value: unknown, format: string, locale: string): string {
  switch (format) {
    case "int":
      return Number(value).toLocaleString(locale);
    case "wad6": {
      const v = BigInt(String(value));
      const micro = (v * 1_000_000n + WAD / 2n) / WAD; // round half up to 6 decimals
      return `${micro / 1_000_000n}.${String(micro % 1_000_000n).padStart(6, "0")}`;
    }
    case "monthDayUtc":
      return new Date(String(value)).toLocaleDateString(locale, { month: "short", day: "numeric", timeZone: "UTC" });
    case "msToS1":
      return (Number(value) / 1000).toFixed(1);
    default:
      throw new Error(`unknown fact format ${format}`);
  }
}
