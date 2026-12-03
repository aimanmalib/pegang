import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT, readJson } from "../config/lib.js";
import { checkPost, formatFact, parsePost, resolvePath, type BipRules } from "./lib.js";

interface Bip {
  rules: BipRules;
  posts: { n: number; date: string | null; topic: string }[];
}

const bip = readJson<Bip>("config/bip.json");
const DIR = join(ROOT, "docs/bip");
const files = readdirSync(DIR).filter((f) => /^\d{2}-.+\.md$/.test(f)).sort();

describe("post checker", () => {
  const rules = bip.rules;
  const ok = "Day 3. Some fact. @buildonbase #StocksMaxxing";

  it("accepts a post with the day prefix and both tags", () => {
    expect(checkPost([ok], rules)).toEqual([]);
  });

  it("rejects missing tags, missing day, long text and long threads", () => {
    expect(checkPost(["Day 1. no tags"], rules)).toEqual(expect.arrayContaining([expect.stringContaining("@buildonbase")]));
    expect(checkPost(["Some fact. @buildonbase #StocksMaxxing"], rules)).toEqual([expect.stringContaining("Day ")]);
    expect(checkPost([`${ok} ${"x".repeat(rules.maxChars)}`], rules)).toEqual([expect.stringContaining("characters")]);
    expect(checkPost(Array(rules.maxThread + 1).fill(ok), rules)).toEqual([expect.stringContaining("thread")]);
  });

  it("formats stored values the way posts write them", () => {
    expect(formatFact(17132, "int", "en-US")).toBe("17,132");
    expect(formatFact("1000537939576369481", "wad6", "en-US")).toBe("1.000538");
    expect(formatFact("1558821201905386994", "wad6", "en-US")).toBe("1.558821");
    expect(formatFact("2026-10-01T16:47:47.000Z", "monthDayUtc", "en-US")).toBe("Oct 1");
    expect(formatFact(1460, "msToS1", "en-US")).toBe("1.5");
    expect(() => formatFact(1, "nope", "en-US")).toThrow();
  });

  it("resolves dotted paths including array indexes", () => {
    expect(resolvePath({ a: [{ b: 7 }] }, "a.0.b")).toBe(7);
    expect(() => resolvePath({ a: 1 }, "a.b")).toThrow();
  });
});

describe("post files", () => {
  it("exist for at least the first post", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  for (const file of files) {
    describe(file, () => {
      const post = parsePost(readFileSync(join(DIR, file), "utf8"));
      const n = Number(file.slice(0, 2));

      it("matches a planned post number and topic in config/bip.json", () => {
        const planned = bip.posts.find((p) => p.n === n);
        expect(planned).toBeDefined();
        expect(file).toBe(`${String(n).padStart(2, "0")}-${planned?.topic}.md`);
      });

      // A template ({placeholder} numbers) gets its facts from the measurements taken on the day it is posted; its filled length
      // is checked by scripts/bip/daily.test.mjs, so here only the tags and the day prefix apply.
      const template = post.texts.some((t) => /\{\w+\}/.test(t));

      it("passes the post rules", () => {
        const problems = checkPost(post.texts, bip.rules);
        expect(template ? problems.filter((p) => !p.includes("characters")) : problems).toEqual([]);
      });

      it.skipIf(template)("every listed fact appears in the post and matches its recorded source", () => {
        expect(post.facts.length).toBeGreaterThan(0);
        const joined = post.texts.join("\n");
        for (const f of post.facts) {
          expect(joined).toContain(f.text);
          const value = resolvePath(readJson(f.source), f.path);
          expect(formatFact(value, f.format, bip.rules.numberLocale)).toBe(f.text);
        }
      });

      it("has no number with three or more digits that is not a listed fact", () => {
        const listed = new Set(post.facts.map((f) => f.text));
        const numbers = post.texts.join("\n").match(/\d[\d,.]*\d|\d/g) ?? [];
        const unlisted = numbers.filter((s) => s.replace(/\D/g, "").length >= 3 && ![...listed].some((t) => t.includes(s)));
        expect(unlisted).toEqual([]);
      });
    });
  }
});
