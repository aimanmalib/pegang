import { describe, expect, it } from "vitest";
import { findInEntries, readJson, scanForbidden, type LanguageRules } from "./lib.js";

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

  it("the scan covers the public documents: both READMEs, the submission material and the video narration", () => {
    expect(rules.forbiddenPhraseScan).toEqual(
      expect.arrayContaining(["README.md", "README.ms.md", "docs/hantar", "scripts/video/skrip.json", "scripts/video/kongsi.txt"]),
    );
  });

  it("checker flags a phrase in a normal key and ignores exempt keys", () => {
    const hits = findInEntries("sample", { "home.title": "You Should look", "disclaimer.full": "no investment advice, you should not", "refusal.advice": "we recommend nothing" }, rules);
    expect(hits).toEqual([{ file: "sample", key: "home.title", phrase: "you should" }]);
  });

  it("language files, templates and posts contain no forbidden phrase", () => {
    expect(scanForbidden(rules)).toEqual([]);
  });
});
