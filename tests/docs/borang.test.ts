import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readJson } from "../config/lib.js";

// docs/hantar/BORANG.md is the submission form draft (H7a). Its numbers are named slots filled on submission day; these checks
// keep the slots named, the fields in form order, and the text free of stale numbers and first/only claims.
const borang = readFileSync(new URL("../../docs/hantar/BORANG.md", import.meta.url), "utf8");

// Slots that are not measures in config/bip.json: values only known on generation day (audit, usage, posts, owner details).
const submissionDaySlots = [
  // Base Sepolia audit (scripts/chain/audit-sepolia.mjs).
  "audit_date",
  "audit_block",
  "distinct_users",
  "agent_notices",
  "passes",
  "followers",
  // Site stats (scripts/measure/stats.mjs): 7-day usage and the monitored symbols that tick the form boxes.
  "lookups_7d",
  "api_7d",
  "skill_7d",
  "mcp_7d",
  "stocks_ticked",
  // GeckoTerminal NVDAc holder count (scripts/bip/holders.mjs, newest evidence/bip/holders-*.json).
  "nvda_holders",
  "nvda_holders_date",
  // Repo URL while PUBLIC, else a public docs link answering 200 (checked by fill.mjs on generation day).
  "repo_or_docs",
  // Project socials: X always, the repo link only while PUBLIC (same check as repo_or_docs).
  "socials",
  // Bankr catalog sentence for the PR state in config/bip.json bankrSkill (BK3).
  "bankr_catalog",
  // Posts (config/bip.json) and the owner's details (fact register, page only).
  "submission_post_url",
  "top_posts",
  "legal_name",
  "telegram_handle",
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

  it("follows the final form: no old version sections or project ID", () => {
    const names = [...sections().keys()];
    expect(names[0]).toBe("Legal name");
    expect(names.at(-1)).toBe("Submission post");
    expect(borang).not.toMatch(/Use version|version [ABS]\b|Project ID/);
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

  it("metrics are labelled testnet, claim nothing on Base mainnet and keep agent notices apart from users", () => {
    const m = sections().get("Core metrics and analytics source") ?? "";
    expect(m).toContain("Base Sepolia testnet");
    for (const line of m.split(" - ").filter((l) => /on chain/i.test(l))) expect(line, line).toMatch(/Base Sepolia testnet/);
    expect(m).toContain("Project wallets are left out");
    expect(m).toMatch(/Agent notices are the agent's own work and are never added to the wallet counts/);
    expect(sections().get("Deployment status")).toMatch(/^Base Sepolia Testnet/);
  });

  it("the owner's details are slots, never values", () => {
    expect(sections().get("Legal name")).toMatch(/^\{legal_name\}/);
    expect(sections().get("Telegram handle")).toMatch(/^\{telegram_handle\}/);
  });

  it("has no spelled-out stale numbers, first/only claims or long dashes", () => {
    const rules = readJson<{ rules: { stalePatterns: string[]; claimPatterns: string[] } }>("config/bip.json").rules;
    for (const p of [...rules.stalePatterns, ...rules.claimPatterns]) expect(new RegExp(p, "i").test(borang), p).toBe(false);
    expect(borang).not.toMatch(/[–—]/);
  });
});
