import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ProofNotice } from "../src/api";
import { Proof } from "../src/components/Proof";
import { span } from "../src/format";
import { messages, type Lang } from "../src/i18n";
import { UiContext } from "../src/ui";

// Fixture shaped like the stored notice: recorded 21:56:23 UTC, effective 05:00:00 UTC the next day.
const proof: ProofNotice = {
  id: 21,
  symbol: "SNDKc",
  kind: 2,
  block: "59675037",
  before: "1000000000000000000",
  after: "8000000000000000000",
  recordedAt: "2026-11-19T21:56:23.733Z",
  effectiveAt: 1795150800,
  leadS: 25417,
};

const render = (lang: Lang, p = proof) =>
  renderToStaticMarkup(createElement(UiContext.Provider, { value: { lang, t: messages(lang), meta: null, setLang: () => {} } }, createElement(Proof, { p })));

describe("agent proof block", () => {
  it("splits a span into hours and minutes rounded to the minute", () => {
    expect(span(25417)).toEqual({ h: 7, m: 4 });
    expect(span(3599)).toEqual({ h: 1, m: 0 });
    expect(span(-5)).toEqual({ h: 0, m: 0 });
  });

  it("shows the gap computed from the stored times, both times, and a link to the notice", () => {
    const html = render("en");
    expect(html).toContain("7 h 4 min");
    expect(html).toContain("SNDKc");
    expect(html).toContain("from 1 to 8");
    // JR4 compact card: both stored times sit in the gap figure source note.
    expect(html).toContain('href="/n/21"');
    expect(html).toMatch(/21:56 UTC/);
    expect(html).toMatch(/05:00 UTC/);
    const text = html.replace(/<[^>]+>/g, " ");
    expect(text.match(/\b(first|only)\b/gi), text).toBeNull();
  });

  it("follows the stored values, not fixed copy", () => {
    const html = render("en", { ...proof, id: 7, symbol: "AAPLc", leadS: 2 * 3600 + 30 * 60 });
    expect(html).toContain("2 h 30 min");
    expect(html).toContain("AAPLc");
    expect(html).toContain('href="/n/7"');
  });

  it("renders in Malay from config/i18n/ms.json", () => {
    const html = render("ms");
    expect(html).toContain(messages("ms").home.proofTitle);
    expect(html).toContain("7 j 4 min");
  });
});
