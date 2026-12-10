import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Config, Connector } from "@wagmi/core";
import { describe, expect, it } from "vitest";
import { WalletButtons } from "../src/components/WalletButtons";
import { messages, type Lang } from "../src/i18n";
import { orderConnectors, walletConfig } from "../src/pass/wallet";
import { UiContext } from "../src/ui";

// Connector stand-ins: only id, uid and name are read by the ordering and the buttons.
const c = (id: string, name: string) => ({ id, uid: `u-${id}`, name }) as unknown as Connector;
const list = [c("coinbaseWalletSDK", "Coinbase Wallet"), c("io.rabby", "Rabby"), c("baseAccount", "Base Account"), c("io.metamask", "MetaMask")];
const render = (lang: Lang, connectors: readonly Connector[]) =>
  renderToStaticMarkup(
    createElement(UiContext.Provider, { value: { lang, t: messages(lang), meta: null, setLang: () => {} } as never }, createElement(WalletButtons, { config: {} as Config, connectors, chainId: null })),
  );

describe("wallet buttons (J2h)", () => {
  it("puts Base Account first, then browser wallets, then the Coinbase Wallet SDK", () => {
    const o = orderConnectors(list);
    expect(o.base?.id).toBe("baseAccount");
    expect(o.others.map((x) => x.id)).toEqual(["io.rabby", "io.metamask", "coinbaseWalletSDK"]);
    expect(orderConnectors(list.filter((x) => x.id !== "baseAccount")).base).toBeNull();
  });

  it("draws Base Account as the main button with its hint, in both languages", () => {
    for (const lang of ["en", "ms"] as const) {
      const t = messages(lang);
      const html = render(lang, list);
      expect(html.indexOf(t.pass.baseAccount)).toBeGreaterThan(-1);
      expect(html.indexOf(t.pass.baseAccount)).toBeLessThan(html.indexOf("Rabby"));
      expect(html).toContain(t.pass.baseAccountHint);
      expect(html).toMatch(/class="btn-main" data-testid="base-account"/);
    }
  });

  it("registers the Base Account connector first in the wagmi config", () => {
    const config = walletConfig({ live: true, chainId: 8453, agent: "0x01", pass: "0x02", rpc: "http://127.0.0.1:1", dataSuffix: "0x", maxTokens: 5, mintAllowed: true }, "Pegang");
    expect(config.connectors[0]?.id).toBe("baseAccount");
  });
});
