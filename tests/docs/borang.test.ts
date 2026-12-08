import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readJson } from "../config/lib.js";

// docs/hantar/BORANG.md is the submission form draft (H7a). Its numbers are named slots filled on submission day; these checks
// keep the slots named, the two traction versions apart, and the text free of stale numbers and first/only claims.
const borang = readFileSync(new URL("../../docs/hantar/BORANG.md", import.meta.url), "utf8");

// Slots that are not measures in config/bip.json: values only known on submission day (owner's form ID and posts, contract data).
const submissionDaySlots = [
  // Version S (Base Sepolia testnet): filled from scripts/chain/audit-sepolia.mjs on submission day.
  "audit_date",
  "audit_block",
  "distinct_users",
  "agent_notices",
  "demo_post_url",
  "post_urls",
  "contracts_date",
  "agent_address",
  "pass_address",
  "onchain_notices",
  "receipts",
];

const sections = (): Map<string, string> => {
  const out = new Map<string, string>();
  for (const part of borang.split(/^## /m).slice(1)) {
    const nl = part.indexOf("\n");
    out.set(part.slice(0, nl).trim(), part.slice(nl + 1).replace(/\s+/g, " ").trim());
  }
  return out;
};

describe("submission form draft", () => {
  it("every slot is a bip measure or a declared submission-day value", () => {
    const bip = readJson<{ measures: Record<string, unknown> }>("config/bip.json");
    const known = new Set([...Object.keys(bip.measures), ...submissionDaySlots]);
    const slots = [...borang.matchAll(/\{([a-z0-9_]+)\}/g)].map((m) => m[1] ?? "");
    expect(slots.length).toBeGreaterThan(0);
    for (const s of slots) expect(known.has(s), `unknown slot {${s}}`).toBe(true);
  });

  it("lists the expected fields, with traction and limitations in both versions", () => {
    const names = [...sections().keys()];
    for (const f of [
      "Project name",
      "Track",
      "Entry type",
      "Project ID",
      "Builder Code",
      "Live product",
      "Demo",
      "Posts",
      "One or two sentences",
      "What was built during the Quest Period",
    ])
      expect(names).toContain(f);
    expect(names.filter((n) => n.startsWith("Traction, version A"))).toHaveLength(1);
    expect(names.filter((n) => n.startsWith("Traction, version B"))).toHaveLength(1);
    expect(names).toContain("Limitations, version A");
    expect(names).toContain("Limitations, version B");
    expect(names).toContain("Limitations, version S");
    expect(names[0]).toBe("Submission post");
  });

  it("marks exactly one version for use", () => {
    expect([...borang.matchAll(/\*\*Use version ([ABS])\*\*/g)]).toHaveLength(1);
  });

  it("the traction method lists every project wallet and only event signatures the contracts declare", () => {
    const traction = readFileSync(new URL("../../docs/hantar/TRACTION.md", import.meta.url), "utf8");
    const sepolia = readJson<{ projectWallets: { address: string }[] }>("config/sepolia.json");
    for (const w of sepolia.projectWallets) expect(traction, w.address).toContain(w.address);
    const src = ["PegangPass", "PegangAgent"]
      .map((c) => readFileSync(new URL(`../../contracts/src/${c}.sol`, import.meta.url), "utf8"))
      .join("\n");
    const declared = new Set(
      [...src.matchAll(/event (\w+)\(([^)]*)\)/g)].map(
        (m) => `${m[1]}(${(m[2] ?? "").split(",").map((p) => p.trim().split(/\s+/)[0]).join(",")})`,
      ),
    );
    const used = [...traction.matchAll(/'([A-Z]\w+\([a-z0-9,]*\))'/g)].map((m) => m[1] ?? "");
    expect(used.length).toBeGreaterThanOrEqual(4);
    for (const sig of used) expect(declared.has(sig), sig).toBe(true);
  });

  it("project ID is the recorded Apply outcome, not a slot", () => {
    const id = sections().get("Project ID") ?? "";
    expect(id).not.toMatch(/\{project_id\}/);
    expect(id).toMatch(/^None issued\./);
  });

  it("version S traction is labelled testnet, claims nothing on Base mainnet and keeps agent notices apart from users", () => {
    const s = sections().get("Traction, version S (use when only the Base Sepolia testnet contracts are live)") ?? "";
    expect(s).toMatch(/^Not on Base mainnet\./);
    expect(s).toContain("Base Sepolia (testnet)");
    expect(s).toMatch(/agent notices: \{agent_notices\} \(agent work,\s+not users\)/);
    expect(s).toContain("Project wallets are excluded");
  });

  it("version A traction is built from chain slots and version B claims nothing on chain", () => {
    const s = sections();
    const a = [...s].find(([k]) => k.startsWith("Traction, version A"))![1];
    const b = [...s].find(([k]) => k.startsWith("Traction, version B"))![1];
    for (const slot of ["{agent_address}", "{pass_address}", "{pass_holders}", "{onchain_notices}"]) expect(a).toContain(slot);
    expect(a).toMatch(/Project wallets are excluded/);
    expect(b).not.toMatch(/\{(agent_address|pass_address|pass_holders|onchain_notices|receipts)\}/);
    expect(b).toMatch(/do not generate usage/);
  });

  it("has no spelled-out stale numbers, first/only claims or long dashes", () => {
    const rules = readJson<{ rules: { stalePatterns: string[]; claimPatterns: string[] } }>("config/bip.json").rules;
    for (const p of [...rules.stalePatterns, ...rules.claimPatterns]) expect(new RegExp(p, "i").test(borang), p).toBe(false);
    expect(borang).not.toMatch(/[–—]/);
  });
});
