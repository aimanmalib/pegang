import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import limits from "../../../config/limits.json";
import mainnet from "../../../config/mainnet.json";
import sepoliaCfg from "../../../config/sepolia.json";
import media from "../../../content/media/home.json";
import type { Meta, SepoliaStats, Stats } from "../src/api";
import { messages, type Lang } from "../src/i18n";
import { HomeFacts, SampleWallet } from "../src/pages/HomeFacts";
import { UiContext } from "../src/ui";

const SAMPLE = (limits.web as { sampleWallet?: string }).sampleWallet ?? "";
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
  sampleWallet: SAMPLE,
  ...over,
});
const render = (lang: Lang, m: Meta | null, el: ReactElement) =>
  renderToStaticMarkup(createElement(UiContext.Provider, { value: { lang, t: messages(lang), meta: m, setLang: () => {} } }, el));

// Fixture shaped like /api/stats; the numbers are made up for the test, not read from the live site.
const sepolia: SepoliaStats = {
  chainId: 84532,
  network: "base-sepolia",
  contracts: { agent: { address: "0xa1", url: "https://explorer.test/address/0xa1" }, pass: { address: "0xb2", url: "https://explorer.test/address/0xb2" } },
  distinctUsers: 0,
  passes: 0,
  holders: 0,
  followers: 0,
  agentNotices: 3,
  uniqueUri: 3,
  uniqueHash: 3,
  projectHits: 0,
  projectWalletsExcluded: [],
  asOfBlock: "123",
  catchingUp: false,
};
const stats = (over: Partial<Stats> = {}): Stats => ({
  tokensMonitored: 7,
  tokensWithHistory: 7,
  distributions: 5,
  ratioChanges: 5,
  latestBlock: "456",
  passHolders: null,
  notices: 11,
  noticesOnchain: 3,
  noticesSince: "2026-11-16T00:00:00Z",
  proof: null,
  prices: { total: 0, fresh: 0, newestAsOf: null, staleAfterS: 3600 },
  usage: null,
  sepolia,
  ...over,
});
const lower = (a: string) => a.toLowerCase();

describe("sample wallet (TM3)", () => {
  it("is a valid address from config that is no project wallet on any chain, and the wallet the home capture shows", () => {
    expect(SAMPLE).toMatch(/^0x[0-9a-fA-F]{40}$/);
    const project = [...sepoliaCfg.projectWallets.map((w) => w.address), ...Object.values(mainnet.wallets as Record<string, string>)].map(lower);
    expect(project.length).toBeGreaterThan(0);
    expect(project).not.toContain(lower(SAMPLE));
    expect(lower(media.wallet)).toBe(lower(SAMPLE));
  });

  it("renders the outlined button to /w/<sample> in both languages, and nothing but the reserved row without meta", () => {
    for (const lang of ["en", "ms"] as const) {
      const t = messages(lang).home;
      const html = render(lang, meta(), createElement(SampleWallet));
      expect(html).toContain(`href="/w/${SAMPLE}"`);
      expect(html).toContain(`class="btn-line"`);
      expect(html).toContain(t.sample);
      expect(html).toContain(t.sampleNote);
      expect(render(lang, null, createElement(SampleWallet))).toBe('<p class="sample"></p>');
      expect(render(lang, meta({ sampleWallet: "not-an-address" }), createElement(SampleWallet))).toBe('<p class="sample"></p>');
    }
  });
});

describe("home number strip (TM3, KP24)", () => {
  it("groups mainnet reads apart from Base Sepolia (testnet) counts, shows 0 as 0 and keeps agent notices apart from users", () => {
    for (const lang of ["en", "ms"] as const) {
      const t = messages(lang);
      const html = render(lang, meta(), createElement(HomeFacts, { s: stats() }));
      const [main, test] = html.split('class="fact-net fact-net-test"');
      expect(main).toContain(t.home.netMainnet);
      for (const label of [t.home.factTokens, t.home.factNotices, t.home.factDistributions]) expect(main).toContain(label);
      expect(main).not.toContain(t.home.factSepoliaUsers);
      expect(test).toContain(t.home.netSepolia);
      expect(test).toMatch(/<span class="fig-value">0<\/span>[\s\S]*?<span class="fact-label">[^<]*<\/span>/);
      expect(test).toContain(t.home.factSepoliaUsers);
      expect(test).toContain(t.home.factAgentOnchain);
      expect(test).toContain('<span class="fig-value">3</span>');
      expect(test).toContain(`href="${sepolia.contracts.pass.url}"`);
      expect(test).toContain(`href="${sepolia.contracts.agent.url}"`);
    }
  });

  it("shows pool price freshness (fresh of total, minutes from the stale limit, as of the newest tick) only when there are pool prices", () => {
    for (const lang of ["en", "ms"] as const) {
      const t = messages(lang);
      const at = "2026-12-09T22:40:00.000Z";
      const html = render(lang, meta(), createElement(HomeFacts, { s: stats({ prices: { total: 75, fresh: 62, newestAsOf: at, staleAfterS: 5400 } }) }));
      const [main] = html.split('class="fact-net fact-net-test"');
      expect(main).toContain(t.home.factPricesValue.replace("{fresh}", "62").replace("{total}", "75"));
      expect(main).toContain(t.home.factPrices.replace("{minutes}", "90"));
      expect(main).toContain('class="as-of');
      expect(render(lang, meta(), createElement(HomeFacts, { s: stats() }))).not.toContain(t.home.factPrices.replace("{minutes}", "60"));
    }
  });

  it("hides the Base Sepolia group while mint_ui is off or the counts are missing", () => {
    const t = messages("en").home;
    expect(render("en", meta({ mintUi: false }), createElement(HomeFacts, { s: stats() }))).not.toContain(t.netSepolia);
    const none = render("en", meta(), createElement(HomeFacts, { s: stats({ sepolia: null }) }));
    expect(none).not.toContain("fact-net-test");
    expect(none).toContain(t.factPasses);
  });
});
