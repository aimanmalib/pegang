import { describe, expect, it } from "vitest";
import en from "../../../config/i18n/en.json";
import ms from "../../../config/i18n/ms.json";
import { catalogLine, configuredSkill } from "../src/bankrCatalog";

const texts = { open: "Under review:", merged: "In the catalog:" };
const pr = "https://github.com/o/skills/pull/1";

describe("Bankr catalog line on /bankr (BK3)", () => {
  it("shows the wording for open and merged PRs with the PR link", () => {
    expect(catalogLine({ prUrl: pr, state: "open" }, texts)).toEqual({ text: "Under review:", url: pr });
    expect(catalogLine({ prUrl: pr, state: "merged" }, texts)).toEqual({ text: "In the catalog:", url: pr });
  });

  it("shows nothing for a closed or unknown state, or a link that is not a GitHub pull request", () => {
    expect(catalogLine({ prUrl: pr, state: "closed" }, texts)).toBeNull();
    expect(catalogLine({ prUrl: pr }, texts)).toBeNull();
    expect(catalogLine({ prUrl: "https://example.com/x", state: "open" }, texts)).toBeNull();
    expect(catalogLine(undefined, texts)).toBeNull();
  });

  it("reads the link and state from config, and the open wording never says listed or available", () => {
    expect(configuredSkill.prUrl).toMatch(/^https:\/\/github\.com\/BankrBot\/skills\/pull\/\d+$/);
    for (const t of [en, ms]) {
      expect(Object.keys(t.bankrPage.catalog).sort()).toEqual(["merged", "open"]);
      expect(t.bankrPage.catalog.open).not.toMatch(/\b(listed|available|tersedia|disenarai)\b/i);
    }
    expect(en.bankrPage.note).not.toMatch(/not listed in any third-party catalog/);
  });
});
