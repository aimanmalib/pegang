import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Meta, WalletView } from "../src/api";
import { messages } from "../src/i18n";
import { Holdings } from "../src/pages/Wallet";
import { UiContext } from "../src/ui";

// Fixture wallet (made up): the Subscribe block links the per wallet feeds served by the API (J2l), also with no holdings,
// because followed Base Sepolia tokens feed it too.
const W = "0x1111111111111111111111111111111111111111";
const view = { wallet: W, block: "100", tokens: [], symbols: {}, prices: {}, pendingTokens: 0 } as unknown as WalletView;
const meta = { mintUi: true, explorer: "https://basescan.org" } as unknown as Meta;

describe("wallet page subscribe links (J2l)", () => {
  it("links RSS and JSON Feed for this wallet in both languages", () => {
    for (const lang of ["en", "ms"] as const) {
      const t = messages(lang);
      const html = renderToStaticMarkup(createElement(UiContext.Provider, { value: { lang, t, meta, setLang: () => {} } }, createElement(Holdings, { view })));
      expect(html).toContain(t.wallet.subscribe);
      expect(html).toContain(`href="/w/${W}/feed.xml"`);
      expect(html).toContain(`href="/w/${W}/feed.json"`);
    }
  });
});
