import { describe, expect, it } from "vitest";
import { flatten, placeholders, readJson } from "./lib.js";

const en = flatten(readJson("config/i18n/en.json"));
const ms = flatten(readJson("config/i18n/ms.json"));

// Fixed disclaimer sentences (PRD 4.1). The English text must stay word for word.
const DISCLAIMER_SENTENCES = [
  "Pegang is an independent information tool.",
  "It is not affiliated with or endorsed by Coinbase, Base, or any company whose stock is referenced.",
  "A Holder Pass shows that a wallet held a token when the pass was issued.",
  "It gives no rights in any company and has no monetary value.",
  "Pegang does not trade, hold funds, or give investment advice.",
  "Coinbase tokenized stocks are available only to persons in eligible jurisdictions outside the United States.",
];

describe("i18n", () => {
  it("en and ms have exactly the same keys", () => {
    const onlyEn = Object.keys(en).filter((k) => !(k in ms));
    const onlyMs = Object.keys(ms).filter((k) => !(k in en));
    expect({ onlyEn, onlyMs }).toEqual({ onlyEn: [], onlyMs: [] });
  });

  it("no value is empty", () => {
    const empty = [...Object.entries(en), ...Object.entries(ms)].filter(([, v]) => v.trim() === "").map(([k]) => k);
    expect(empty).toEqual([]);
  });

  it("placeholders match between en and ms", () => {
    const diff = Object.keys(en).filter((k) => ms[k] !== undefined && placeholders(en[k] ?? "").join() !== placeholders(ms[k] ?? "").join());
    expect(diff).toEqual([]);
  });

  it("carries the fixed disclaimer in both languages", () => {
    const text = en["disclaimer.full"] ?? "";
    for (const s of DISCLAIMER_SENTENCES) expect(text).toContain(s);
    expect((ms["disclaimer.full"] ?? "").length).toBeGreaterThan(0);
  });
});
