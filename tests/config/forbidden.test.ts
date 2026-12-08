import { describe, expect, it } from "vitest";
import { findInEntries, findPatterns, flatten, readJson, scanAiMentions, scanForbidden, type LanguageRules } from "./lib.js";

const rules = readJson<{ language: LanguageRules }>("config/limits.json").language;

// Minimum list from PRD 4.1. The config may add phrases but must not drop these.
const PRD_MINIMUM = [
  "shareholder", "own shares", "owns shares", "you should", "we recommend", "buy now",
  "sell now", "good investment", "undervalued", "overvalued", "price target", "guaranteed",
];

describe("forbidden phrases", () => {
  it("config keeps the PRD minimum list and the exempt prefixes", () => {
    for (const p of PRD_MINIMUM) expect(rules.forbiddenPhrases).toContain(p);
    expect(rules.forbiddenPhraseExemptKeyPrefixes).toEqual(expect.arrayContaining(["disclaimer.", "refusal."]));
  });

  it("the scan covers the public documents: both READMEs, the root security policy, the submission material and the video narration", () => {
    expect(rules.forbiddenPhraseScan).toEqual(
      expect.arrayContaining(["README.md", "README.ms.md", "SECURITY.md", "docs/hantar", "scripts/video/skrip.json", "scripts/video/kongsi.txt"]),
    );
  });

  it("checker flags a phrase in a normal key and ignores exempt keys", () => {
    const hits = findInEntries("sample", { "home.title": "You Should look", "disclaimer.full": "no investment advice, you should not", "refusal.advice": "we recommend nothing" }, rules);
    expect(hits).toEqual([{ file: "sample", key: "home.title", phrase: "you should" }]);
  });

  it("flatten reaches strings inside arrays of objects, so narration lines are scanned", () => {
    const entries = flatten({ baris: [{ sari: "Buy now.", baca: "fine" }], peta: { a: ["x", "y"] } });
    expect(entries).toEqual({ "baris.0.sari": "Buy now.", "baris.0.baca": "fine", "peta.a": "x y" });
    expect(findInEntries("skrip.json", entries, rules)).toEqual([{ file: "skrip.json", key: "baris.0.sari", phrase: "buy now" }]);
  });

  it("language files, templates and posts contain no forbidden phrase", () => {
    expect(scanForbidden(rules)).toEqual([]);
  });

  it("AI mention patterns catch a disclosure heading and a voice label, but not the agent-facing skill line", () => {
    const p = rules.aiMentionPatterns;
    expect(findPatterns("a", "intro\n## AI disclosure\nI build with", p).map((h) => h.pattern)).toContain("^#+ *AI disclosure");
    expect(findPatterns("b", "The narration is an AI voice clone of the builder.", p)).not.toEqual([]);
    expect(findPatterns("c", "Instructions for AI agents, in English", p)).toEqual([]);
  });

  it("public material does not mention how the project was built (D366)", () => {
    expect(rules.aiMentionExtraScan).toContain("config/bip.json");
    expect(scanAiMentions(rules)).toEqual([]);
  });
});
