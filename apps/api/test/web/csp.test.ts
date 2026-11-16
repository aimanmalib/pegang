import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cspHeader, type CspDirectives } from "../../src/web/csp.js";

describe("cspHeader", () => {
  const base: CspDirectives = { "default-src": ["'self'"], "connect-src": ["'self'"], "frame-ancestors": ["'none'"] };

  it("adds each RPC origin to connect-src once, drops paths and ignores non-http values", () => {
    const h = cspHeader(base, ["https://rpc.example.test/base?key=x", "https://rpc.example.test/other", "http://127.0.0.1:18545", "ws://x.test", "nonsense", undefined]);
    expect(h).toBe("default-src 'self'; connect-src 'self' https://rpc.example.test http://127.0.0.1:18545; frame-ancestors 'none'");
    expect(base["connect-src"]).toEqual(["'self'"]);
  });

  it("creates connect-src when the config has none, and writes value-less directives bare", () => {
    expect(cspHeader({ "default-src": ["'self'"], "block-all-mixed-content": [] }, ["https://a.test"])).toBe(
      "default-src 'self'; block-all-mixed-content; connect-src 'self' https://a.test",
    );
  });

  it("the shipped policy allows no third-party or inline scripts", () => {
    const limits = JSON.parse(readFileSync(new URL("../../../../config/limits.json", import.meta.url), "utf8")) as { web: { csp: CspDirectives } };
    const csp = limits.web.csp;
    expect(csp["script-src"]).toEqual(["'self'"]);
    expect(csp["object-src"]).toEqual(["'none'"]);
    expect(csp["frame-ancestors"]).toEqual(["'none'"]);
    expect(Object.values(csp).flat().some((v) => v.includes("unsafe-eval"))).toBe(false);
  });
});
