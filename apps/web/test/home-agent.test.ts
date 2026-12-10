import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import call from "../../../content/examples/mcp-call.json";
import mcp from "../../../content/api/mcp.json";
import { messages, type Lang } from "../src/i18n";
import {
  AGENT_STATS_PATH,
  AgentCountView,
  McpCall,
  McpTools,
  type AgentStats,
} from "../src/pages/HomeAgent";
import { UiContext } from "../src/ui";

const ui = (lang: Lang, el: ReturnType<typeof createElement>) =>
  renderToStaticMarkup(
    createElement(
      UiContext.Provider,
      { value: { lang, t: messages(lang), meta: null, setLang: () => {} } },
      el,
    ),
  );

// Made-up figures: whatever /v1/stats answers is what the hero prints.
const v = (notices: number, onchain = 0): AgentStats => ({
  notices,
  noticesOnchain: onchain,
  noticesSince: "2026-11-16T16:01:17.818Z",
});

describe("hero agent count (J4f)", () => {
  it("reads the public /v1/stats answer", () => {
    expect(AGENT_STATS_PATH).toBe("/v1/stats");
  });

  it("prints the notices figure it is given, in both languages", () => {
    for (const lang of ["en", "ms"] as const) {
      const a = ui(lang, createElement(AgentCountView, { v: v(4321) }));
      expect(a).toContain("4,321");
      expect(a).not.toContain("{n}");
      const b = ui(lang, createElement(AgentCountView, { v: v(7) }));
      expect(b).toMatch(/>7</);
      expect(b).not.toContain("4,321");
    }
  });

  it("names the on-chain share only when there is one, with the testnet label", () => {
    expect(ui("en", createElement(AgentCountView, { v: v(10) }))).not.toContain(
      "Sepolia",
    );
    expect(ui("en", createElement(AgentCountView, { v: v(10, 2) }))).toContain(
      "Base Sepolia (testnet)",
    );
  });

  it("holds an empty line while loading", () => {
    expect(ui("en", createElement(AgentCountView, { v: null }))).toBe(
      '<p class="agent-count" aria-hidden="true"></p>',
    );
  });
});

describe("hero MCP call (J4f)", () => {
  it("is a tools/call to one of the server's tools, and the answer is for the symbol asked", () => {
    expect(call.request.method).toBe("tools/call");
    expect(Object.keys(mcp.tools)).toContain(call.request.params.name);
    expect(call.answer.symbol).toBe(call.request.params.arguments.symbol);
    expect(Number.isNaN(Date.parse(call.capturedAt))).toBe(false);
  });

  it("prints the call and the answer from the content file", () => {
    for (const lang of ["en", "ms"] as const) {
      const html = ui(lang, createElement(McpCall));
      expect(html).toContain(call.request.params.name);
      expect(html).toContain(call.answer.multiplier);
      expect(html).toContain(`POST ${call.path}`);
    }
  });

  it("lists exactly the server's tools, with copy in both languages", () => {
    for (const lang of ["en", "ms"] as const) {
      const html = ui(lang, createElement(McpTools));
      for (const k of Object.keys(mcp.tools))
        expect(html).toContain(`<code>${k}</code>`);
      expect(Object.keys(messages(lang).home.mcpTools).sort()).toEqual(
        Object.keys(mcp.tools).sort(),
      );
    }
  });
});

// Night ledger tokens: same colour names as the paper theme, and the text pairs keep WCAG AA in both.
const css = readFileSync(
  new URL("../src/styles/tokens.css", import.meta.url),
  "utf8",
);
const block = (sel: string) => {
  const i = css.indexOf(`${sel} {`);
  return css.slice(i, css.indexOf("}", i));
};
const colours = (b: string) =>
  Object.fromEntries(
    [...b.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map((m) => [m[1], m[2]]),
  );
const lum = (hex: string) => {
  const c = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

describe("dark theme tokens (J4f)", () => {
  const light = colours(block(":root"));
  const dark = colours(block(':root[data-theme="dark"]'));

  it("sets every colour token the paper theme sets", () => {
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  });

  it("keeps AA text contrast in both themes", () => {
    for (const t of [light, dark]) {
      for (const bg of ["paper", "paper-deep", "card"]) {
        for (const fg of ["ink", "ink-soft", "green", "green-ink", "rust"])
          expect(
            ratio(t[fg]!, t[bg]!),
            `${fg} on ${bg}`,
          ).toBeGreaterThanOrEqual(4.5);
      }
      expect(
        ratio(t.paper!, t.green!),
        "paper on green",
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        ratio(t.ink!, t["green-wash"]!),
        "ink on green-wash",
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
});
