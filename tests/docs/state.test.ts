import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, readJson } from "../config/lib.js";

// The public documents describe which features are live. Their limitations lists must agree with config/flags.json, so a
// flag change that is not carried into the documents fails here (P5b: the READMEs said Tanya Pegang was off after it went live).

const DOCS = [
  { file: "README.md", heading: "## Limitations" },
  { file: "README.ms.md", heading: "## Had" },
  { file: "docs/hantar/HANTAR.md", heading: "## Limitations" },
];

// Flag -> the feature name the documents use. Only flags with a user-facing name are listed.
const FEATURES: Record<string, string> = { ask: "Tanya Pegang", mint_ui: "Holder Pass" };

// Words that say a feature is not available, in English and Bahasa Melayu.
const OFF = /\b(off|switched off|not live|dimatikan|belum hidup)\b/i;

function limitationBullets(markdown: string, heading: string): string[] {
  const start = markdown.indexOf(`\n${heading}\n`);
  if (start < 0) return [];
  const rest = markdown.slice(start + heading.length + 2);
  const end = rest.search(/\n## /);
  const section = end < 0 ? rest : rest.slice(0, end);
  return section.split(/\n(?=- )/).filter((b) => b.startsWith("- ")).map((b) => b.replace(/\s+/g, " "));
}

function mismatches(bullets: string[], flags: Record<string, boolean>): string[] {
  const out: string[] = [];
  for (const [flag, name] of Object.entries(FEATURES)) {
    const about = bullets.filter((b) => b.includes(name));
    if (flags[flag] && about.some((b) => OFF.test(b))) out.push(`${name} is on but listed as off`);
    if (!flags[flag] && about.length === 0) out.push(`${name} is off but not listed`);
  }
  return out;
}

describe("documents agree with config/flags.json", () => {
  const flags = readJson<Record<string, boolean>>("config/flags.json");

  for (const { file, heading } of DOCS) {
    it(`${file} limitations match the flags`, () => {
      const bullets = limitationBullets(readFileSync(join(ROOT, file), "utf8"), heading);
      expect(bullets.length).toBeGreaterThan(0);
      expect(mismatches(bullets, flags)).toEqual([]);
    });
  }

  it("the check reports an on feature listed as off and an off feature missing (fixture)", () => {
    const md = "x\n## Limitations\n\n- Tanya Pegang is built but switched off.\n- Data is public.\n\n## Next\n- Holder Pass\n";
    const bullets = limitationBullets(md, "## Limitations");
    expect(bullets).toHaveLength(2);
    expect(mismatches(bullets, { ask: true, mint_ui: false })).toEqual([
      "Tanya Pegang is on but listed as off",
      "Holder Pass is off but not listed",
    ]);
    expect(mismatches(bullets, { ask: false, mint_ui: true })).toEqual([]);
  });
});
