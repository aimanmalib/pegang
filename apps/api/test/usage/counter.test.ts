// Usage counts (KP28, ADR 0033): one wallet twice in a day counts once, a new day brings a new salt, measuring traffic, excluded
// IPs and project wallets are never counted, the site's own calls stay out of v1_calls_program, and usage_daily has no
// column that could hold an address, IP or user agent.
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config.js";
import { openUsageDb, usageCounter, type UsageConfig, type UsageRequest } from "../../src/usage/counter.js";
import { envExcludeIps, projectWallets } from "../../src/usage/setup.js";

const cfg: UsageConfig = { excludeIps: ["127.0.0.0/8", "10.0.0.0/8"], skillPaths: ["/skill.md", "/openapi.json"], seen_max: 1000, days: 7 };
const PROJECT = "0x00000000000000000000000000000000000000aa";
const A = "0x1111111111111111111111111111111111111111";
const B = "0x2222222222222222222222222222222222222222";
const DAY = Date.parse("2026-12-08T10:00:00Z");

function setup(opts: { excludeIps?: string[]; seenMax?: number } = {}) {
  const db = openUsageDb(":memory:");
  let now = DAY;
  const salts: Buffer[] = [];
  const counter = usageCounter(db, { ...cfg, seen_max: opts.seenMax ?? cfg.seen_max }, {
    projectWallets: [PROJECT],
    excludeIps: opts.excludeIps ?? cfg.excludeIps,
    method: "how we count",
    nowMs: () => now,
    salt: () => {
      const s = Buffer.alloc(32, salts.length + 1);
      salts.push(s);
      return s;
    },
  });
  return { db, counter, salts, setNow: (ms: number) => (now = ms) };
}

const req = (url: string, h: Record<string, string> = {}, ip = "203.0.113.9", method = "GET"): UsageRequest => ({ method, url, ip, headers: h });

describe("usage counter", () => {
  it("counts one wallet looked up twice in a day once, through either route and any letter case", () => {
    const { counter } = setup();
    counter.record(req(`/api/w/${A}`, { "x-pegang-client": "web" }), 200);
    counter.record(req(`/v1/wallet/${A.toUpperCase().replace("0X", "0x")}`), 200);
    counter.record(req(`/api/w/${B}`, { "x-pegang-client": "web" }), 200);
    expect(counter.summary().today.wallet_lookups).toBe(2);
  });

  it("starts a new salt and a new set on a new UTC day", () => {
    const { counter, salts, setNow } = setup();
    counter.record(req(`/api/w/${A}`), 200);
    setNow(DAY + 86_400_000);
    counter.record(req(`/api/w/${A}`), 200);
    expect(salts.length).toBe(2);
    expect(salts[0]?.equals(salts[1] as Buffer)).toBe(false);
    const s = counter.summary();
    expect(s.today.wallet_lookups).toBe(1);
    expect(s.last7d.wallet_lookups).toBe(2);
    expect(s.days.map((d) => d.day)).toEqual(["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"]);
  });

  it("leaves out x-pegang-measure, excluded IPs (including IPv4-mapped) and project wallets from every count", () => {
    const { counter } = setup();
    counter.record(req(`/v1/wallet/${A}`, { "x-pegang-measure": "1" }), 200);
    counter.record(req("/skill.md", { "x-pegang-measure": "1" }), 200);
    counter.record(req(`/v1/wallet/${A}`, {}, "127.0.0.1"), 200);
    counter.record(req("/v1/tokens", {}, "::ffff:10.1.2.3"), 200);
    counter.record(req(`/v1/wallet/${PROJECT.toUpperCase().replace("0X", "0x")}`), 200);
    counter.add("mcp_calls", { ip: "10.0.0.5", headers: {} });
    counter.add("mcp_calls", { ip: "198.51.100.1", headers: { "x-pegang-measure": "1" } });
    expect(counter.summary().today).toEqual({ wallet_lookups: 0, v1_calls_program: 0, skill_fetches: 0, mcp_calls: 0, x402_settled: 0 });
  });

  it("counts /v1 calls from programs only, not the site's own pages", () => {
    const { counter } = setup();
    counter.record(req("/v1/tokens", { "x-pegang-client": "web" }), 200);
    counter.record(req("/v1/ask", { "x-pegang-client": "web" }, undefined, "POST"), 200);
    counter.record(req("/v1/tokens?x=1"), 200);
    counter.record(req("/v1/notices?since=3"), 200);
    counter.record(req("/v1/token/NVDAc"), 404);
    const t = counter.summary().today;
    expect(t.v1_calls_program).toBe(2);
  });

  it("counts skill fetches and MCP tool calls", () => {
    const { counter } = setup();
    counter.record(req("/skill.md"), 200);
    counter.record(req("/openapi.json?v=1"), 200);
    counter.record(req("/skill.md", {}, undefined, "HEAD"), 200);
    counter.add("mcp_calls", { ip: "198.51.100.1", headers: {} });
    const t = counter.summary().today;
    expect(t.skill_fetches).toBe(2);
    expect(t.mcp_calls).toBe(1);
  });

  it("stops counting new wallets past seen_max instead of counting a wallet twice", () => {
    const { counter } = setup({ seenMax: 1 });
    counter.record(req(`/api/w/${A}`), 200);
    counter.record(req(`/api/w/${B}`), 200);
    counter.record(req(`/api/w/${A}`), 200);
    expect(counter.summary().today.wallet_lookups).toBe(1);
  });

  it("keeps usage_daily to day, metric and n: no column for an address, IP or user agent", () => {
    const { db, counter } = setup();
    counter.record(req(`/api/w/${A}`), 200);
    const cols = (db.prepare("PRAGMA table_info(usage_daily)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toEqual(["day", "metric", "n"]);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
    expect(tables).toEqual(["usage_daily"]);
    const dump = JSON.stringify(db.prepare("SELECT * FROM usage_daily").all());
    expect(dump.toLowerCase()).not.toContain(A.slice(2, 12));
    expect(dump).not.toContain("203.0.113.9");
  });

  it("reports the window, the first counted day and the method text", () => {
    const { counter } = setup();
    expect(counter.summary().since).toBeNull();
    counter.record(req("/skill.md"), 200);
    const s = counter.summary();
    expect(s).toMatchObject({ windowDays: 7, since: "2026-12-08", method: "how we count" });
    expect(s.days).toHaveLength(7);
  });
});

describe("usage config", () => {
  it("reads limits.json usage and lists the project wallets from mainnet.json", () => {
    const u = loadConfig<{ usage: UsageConfig }>("limits").usage;
    expect(u.days).toBeGreaterThan(0);
    expect(u.skillPaths).toContain("/skill.md");
    const wallets = loadConfig<{ wallets: Record<string, string> }>("mainnet").wallets;
    expect(projectWallets()).toEqual(expect.arrayContaining(Object.values(wallets)));
  });

  it("reads host addresses from a comma separated environment value", () => {
    expect(envExcludeIps(" 198.51.100.7, ,2001:db8::1 ")).toEqual(["198.51.100.7", "2001:db8::1"]);
    expect(envExcludeIps("")).toEqual([]);
  });
});
