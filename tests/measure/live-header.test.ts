// Browser scripts that open the live site must mark their traffic with x-pegang-measure, so screenshots, clips and recordings
// are never counted as use on /stats (usage counter skips requests that carry it).
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "..", "..");
const DIRS = ["e2e", "scripts"];
const LIVE = /pegang\.sasateguh\.com/;
const BROWSER = /\.(new_context|new_page)\(|newContext\(|newPage\(/;

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(py|mjs|ts)$/.test(name) && !name.includes(".test.")) out.push(p);
  }
  return out;
}

describe("live browser scripts carry the measurement header", () => {
  const scripts = DIRS.flatMap((d) => files(join(ROOT, d))).filter((p) => {
    const s = readFileSync(p, "utf8");
    return LIVE.test(s) && BROWSER.test(s);
  });

  it("finds the live browser scripts", () => {
    expect(scripts.length).toBeGreaterThanOrEqual(3);
  });

  it.each(scripts.map((p) => [p.slice(ROOT.length + 1), p]))("%s sends x-pegang-measure", (_name, p) => {
    expect(readFileSync(p, "utf8")).toContain("x-pegang-measure");
  });
});
