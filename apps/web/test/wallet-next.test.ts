import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Meta, TokenPosition, WalletView } from "../src/api";
import { messages, type Lang } from "../src/i18n";
import { Holdings } from "../src/pages/Wallet";
import { UiContext } from "../src/ui";
import { followSymbol } from "../src/wallet-next";

// Fixture wallet: addresses, symbols and values are made up for the test.
const pos = (token: string, valueUsd: number | null): TokenPosition =>
  ({ token, raw: "1000000000000000000", units: 1, valueUsd, price: null, eventsHeld: 0, distributions: 0, dividendUnits: 0, dividendValueUsd: null }) as unknown as TokenPosition;
const view = (tokens: TokenPosition[]): WalletView =>
  ({
    address: "0x00000000000000000000000000000000000000a1",
    block: "100",
    tokens,
    symbols: { "0xb1": { symbol: "AAPLc", name: "A" }, "0xb2": { symbol: "NVDAc", name: "N" }, "0xb3": { symbol: "TSLAc", name: "T" } },
    prices: {},
    pendingTokens: 0,
  }) as unknown as WalletView;
const meta = (mintUi: boolean): Meta => ({ mintUi, explorer: "https://basescan.org" }) as unknown as Meta;
const render = (lang: Lang, mintUi: boolean, v: WalletView) =>
  renderToStaticMarkup(createElement(UiContext.Provider, { value: { lang, t: messages(lang), meta: meta(mintUi), setLang: () => {} } }, createElement(Holdings, { view: v })));

describe("wallet page next steps (P14)", () => {
  it("follows the holding with the largest value, else the first in the list", () => {
    expect(followSymbol(view([pos("0xB1", 10), pos("0xB2", 250), pos("0xB3", null)]))).toBe("NVDAc");
    expect(followSymbol(view([pos("0xB3", null), pos("0xB1", 5)]))).toBe("AAPLc");
    expect(followSymbol(view([pos("0xB3", null), pos("0xB1", null)]))).toBe("TSLAc");
    expect(followSymbol(view([]))).toBeNull();
  });

  it("shows the pass and follow buttons when mint_ui is on, in both languages", () => {
    for (const lang of ["en", "ms"] as const) {
      const t = messages(lang);
      const html = render(lang, true, view([pos("0xB1", 10), pos("0xB2", 250)]));
      expect(html).toContain('href="/pass"');
      expect(html).toContain(t.wallet.takePass);
      expect(html).toContain('href="/t/NVDAc"');
      expect(html).toContain(t.wallet.follow.replace("{symbol}", "NVDAc"));
      expect(html).not.toContain(t.wallet.passSoon);
    }
  });

  it("keeps the old line and no buttons when mint_ui is off", () => {
    const t = messages("en");
    const html = render("en", false, view([pos("0xB1", 10)]));
    expect(html).toContain(t.wallet.passSoon);
    expect(html).not.toContain("wallet-next");
    expect(html).not.toContain('href="/pass"');
  });

  it("shows no buttons for a wallet with no monitored token", () => {
    expect(render("en", true, view([]))).not.toContain("wallet-next");
  });
});
