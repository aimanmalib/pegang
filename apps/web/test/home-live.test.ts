import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import limits from "../../../config/limits.json";
import type { Meta, NoticeItem, ProofNotice, Stats } from "../src/api";
import { messages, type Lang } from "../src/i18n";
import { ago, latestFromFeed } from "../src/live";
import { HomeLive, LiveList } from "../src/pages/HomeLive";
import { UiContext } from "../src/ui";

const strip = (limits.web as { liveStrip?: { count: number; refresh_s: number; retry_s: number } }).liveStrip;

// Fixtures shaped like /feed.json items; ids, symbols and times are made up for the test.
const notice = (id: number, createdAt: string, extra: Partial<NoticeItem> = {}): NoticeItem => ({
  id,
  kind: 3,
  token: "0xb2",
  symbol: `T${id}c`,
  dataHash: "0x00",
  createdAt,
  block: String(1000 + id),
  status: "offchain",
  document: `https://example.test/n/${id}.json`,
  tx: null,
  network: null,
  onchainId: null,
  ...extra,
});
const feed = {
  items: [
    { _pegang: notice(5, "2026-12-01T00:00:00Z") },
    { _pegang: notice(9, "2026-12-07T10:00:00Z") },
    { _pegang: { group: { notices: [notice(7, "2026-12-05T00:00:00Z", { kind: 1 }), notice(8, "2026-12-06T00:00:00Z", { kind: 1 })] } } },
    { _pegang: notice(2, "2026-11-20T00:00:00Z") },
  ],
};

const meta = (over: Partial<Meta> = {}): Meta => ({
  mintNotice: false,
  mintUi: true,
  explorer: "https://basescan.org",
  publicUrl: null,
  shareIntent: null,
  inbox: false,
  receipts: false,
  ask: false,
  relay: false,
  walletRetries: null,
  sampleWallet: null,
  liveStrip: strip ?? null,
  ...over,
});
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
const stats = (users: number): Stats => ({ proof, sepolia: { distinctUsers: users } } as unknown as Stats);
const render = (lang: Lang, m: Meta | null, s: Stats | null) =>
  renderToStaticMarkup(createElement(UiContext.Provider, { value: { lang, t: messages(lang), meta: m, setLang: () => {} } }, createElement(HomeLive, { s })));

describe("home live notice strip (JR4)", () => {
  it("has its count and timings in limits.json web.liveStrip", () => {
    expect(strip).toBeDefined();
    expect(Number.isInteger(strip!.count) && strip!.count > 0).toBe(true);
    expect(strip!.refresh_s).toBeGreaterThan(0);
    expect(strip!.retry_s).toBeGreaterThan(0);
  });

  it("unfolds day groups and keeps the newest notices first, up to count", () => {
    expect(latestFromFeed(feed, 3).map((n) => n.id)).toEqual([9, 8, 7]);
    expect(latestFromFeed(feed, 10).map((n) => n.id)).toEqual([9, 8, 7, 5, 2]);
    expect(latestFromFeed({ items: [...feed.items, { _pegang: notice(9, "2026-12-07T10:00:00Z") }] }, 10).filter((n) => n.id === 9)).toHaveLength(1);
    expect(latestFromFeed(null, 4)).toEqual([]);
    expect(latestFromFeed(feed, 0)).toEqual([]);
  });

  it("writes relative times in the page language", () => {
    const now = Date.parse("2026-12-07T13:00:00Z");
    expect(ago("en", "2026-12-07T10:00:00Z", now)).toBe("3 hours ago");
    expect(ago("en", "2026-12-07T12:59:40Z", now)).toBe("now");
    expect(ago("en", "2026-12-05T13:00:00Z", now)).toBe("2 days ago");
    expect(ago("ms", "2026-12-07T10:00:00Z", now)).toMatch(/3 jam/);
  });

  it("holds the strip height with one placeholder row per configured notice while the feed loads", () => {
    const html = render("en", meta(), null);
    expect(html.match(/live-skel/g)).toHaveLength(strip!.count);
    expect(html).toContain(`--rows:${strip!.count}`);
    expect(html).toContain(messages("en").home.liveTitle);
    expect(html).toContain('href="/feed"');
    expect(render("en", meta({ liveStrip: { count: 2, refresh_s: 60, retry_s: 15 } }), null).match(/live-skel/g)).toHaveLength(2);
  });

  it("hides the strip when /api/meta has no liveStrip", () => {
    expect(render("en", meta({ liveStrip: null }), null)).not.toContain("live-strip");
  });

  it("puts the proof card first, with the Base Sepolia users line only above 0", () => {
    const zero = render("en", meta(), stats(0));
    expect(zero.indexOf("proof-title")).toBeLessThan(zero.indexOf("live-title"));
    expect(zero).toContain("7 h 4 min");
    expect(zero).toContain('href="/n/21"');
    expect(zero).not.toContain("proof-users");
    const some = render("ms", meta(), stats(12));
    expect(some).toContain("proof-users");
    expect(some).toContain("12 dompet");
    expect(render("en", meta({ mintUi: false }), stats(12))).not.toContain("proof-users");
  });

  it("gives an on-chain row its explorer link as an end column with the full network label, not a second line", () => {
    const now = Date.parse("2026-12-07T13:00:00Z");
    const tx = "https://base-sepolia.blockscout.com/tx/0xab";
    const list = (lang: Lang, notices: NoticeItem[]) =>
      renderToStaticMarkup(
        createElement(UiContext.Provider, { value: { lang, t: messages(lang), meta: meta(), setLang: () => {} } }, createElement(LiveList, { notices, now })),
      );
    const mixed = list("en", [notice(9, "2026-12-07T10:00:00Z", { tx, network: "base-sepolia" }), notice(8, "2026-12-06T00:00:00Z")]);
    expect(mixed).toContain("live-list live-list-tx");
    expect(mixed.match(/live-row live-row-tx/g)).toHaveLength(1);
    expect(mixed).toContain(`href="${tx}"`);
    expect(mixed).toContain(messages("en").home.liveTxSepolia);
    expect(mixed.indexOf("live-tx")).toBeGreaterThan(mixed.indexOf("live-main"));
    expect(list("ms", [notice(9, "2026-12-07T10:00:00Z", { tx, network: "base" })])).toContain(messages("ms").home.liveTxBase);
    const offchain = list("en", [notice(8, "2026-12-06T00:00:00Z")]);
    expect(offchain).not.toContain("live-list-tx");
    expect(offchain).not.toContain("live-tx");
  });
});
