import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { configDir, loadConfig, loadMessages } from "../src/config.js";

const made: string[] = [];
afterEach(() => {
  delete process.env.PEGANG_CONFIG_DIR;
  while (made.length) rmSync(made.pop()!, { recursive: true, force: true });
});

function fixtureDir(): string {
  const d = mkdtempSync(join(tmpdir(), "pegang-config-"));
  made.push(d);
  mkdirSync(join(d, "i18n"));
  writeFileSync(join(d, "flags.json"), JSON.stringify({ $comment: "x", ask: true }));
  writeFileSync(join(d, "i18n", "ms.json"), JSON.stringify({ app: { name: "N" } }));
  return d;
}

describe("config loader", () => {
  it("reads the repository config by default", () => {
    expect(loadConfig<{ chainId: number }>("mainnet").chainId).toBe(8453);
  });

  it("honours PEGANG_CONFIG_DIR and strips $ comment keys", () => {
    const d = fixtureDir();
    process.env.PEGANG_CONFIG_DIR = d;
    expect(configDir()).toBe(d);
    expect(loadConfig("flags")).toEqual({ ask: true });
    expect(loadMessages("ms")).toEqual({ app: { name: "N" } });
  });
});
