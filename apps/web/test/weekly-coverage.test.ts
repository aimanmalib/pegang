// Weekly report coverage (P16b, ADR 0056): version 2 reports list each token that did not cover the weekend with its
// reason and the coverage limit; version 1 reports (symbols only) keep the one-line list.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { messages, type Lang } from "../src/i18n";
import { NotCoveredList, type Report } from "../src/pages/Weekly";
import { UiContext } from "../src/ui";

const render = (lang: Lang, r: Report) =>
  renderToStaticMarkup(createElement(UiContext.Provider, { value: { lang, t: messages(lang), meta: null, setLang: () => {} } }, createElement(NotCoveredList, { r })));

const base = { date: "2026-12-07", weekend: { from: 0, to: 1 }, tokens: [], changes: [], notices: [], scheduled: [] };

describe("weekly not covered list", () => {
  it("names each reason with readings, the longest hole and the limit in minutes, in EN and BM", () => {
    const r: Report = {
      ...base,
      coverage: { maxGapS: 3600 },
      notCovered: [
        { symbol: "NVDAc", reason: "gap", ticks: 98, largestGapS: 3 * 3600 + 20 * 60 },
        { symbol: "TSLAc", reason: "no_reference", ticks: 0, largestGapS: 183_600 },
        { symbol: "AAPLc", reason: "no_pool", ticks: 0, largestGapS: 183_600 },
      ],
    };
    for (const lang of ["en", "ms"] as const) {
      const w = messages(lang).weekly;
      const html = render(lang, r);
      expect(html).toContain(w.notCoveredLead.replace("{minutes}", "60"));
      expect(html).toContain(w.reasonGap.replace("{symbol}", "NVDAc").replace("{ticks}", "98").replace("{h}", "3").replace("{m}", "20"));
      expect(html).toContain(w.reasonNoReference.replace("{symbol}", "TSLAc"));
      expect(html).toContain(w.reasonNoPool.replace("{symbol}", "AAPLc"));
    }
  });

  it("keeps the one-line list for a version 1 report and renders nothing when every token was covered", () => {
    const w = messages("en").weekly;
    expect(render("en", { ...base, notCovered: ["CRCLc", "TSLAc"] })).toContain(w.notCovered.replace("{symbols}", "CRCLc, TSLAc"));
    expect(render("en", { ...base, notCovered: [] })).toBe("");
  });
});
