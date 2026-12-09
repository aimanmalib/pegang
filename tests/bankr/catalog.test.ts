// The Bankr skills catalog submission in evidence/bankr-catalog/ (ADR 0050): the committed copy is what the script writes now, and
// every file has the shape the catalog asks for. The sabotage cases prove the checks fail on a wrong slug or an unfilled slot.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bankrCatalogFiles, CATALOG_SLUG, logoSource } from "../../apps/api/src/v1/bankr-catalog.js";
import { openApi } from "../../apps/api/src/v1/docs.js";
import { skillValues } from "../../apps/api/src/v1/setup.js";
import { readJson, ROOT } from "../config/lib.js";

const OUT = join(ROOT, "evidence", "bankr-catalog");
const SKILL = join(CATALOG_SLUG, "SKILL.md");
const CATALOG = join(CATALOG_SLUG, "catalog.json");
const LOGO = join(CATALOG_SLUG, "logo.svg");

const KEYS = ["schemaVersion", "slug", "provider", "providerUrl", "logo", "demo", "setup", "install"];
const DEMO_KEYS = ["title", "language", "code"];
const INSTALL_KEYS = ["type", "repoPath", "command"];

const aiPatterns = readJson<{ language: { aiMentionPatterns: string[] } }>("config/limits.json").language.aiMentionPatterns.map(
  (p) => new RegExp(p, "im"),
);

/** Problems with one set of catalog files; empty = the set is fit to copy into the catalog folder. */
function problems(files: Record<string, string>): string[] {
  const out: string[] = [];
  const doc = openApi("u", 1);
  const gets = Object.entries(doc.paths).filter(([, m]) => m.get).map(([p]) => p.split("/"));
  // A template segment {x} matches any value (NVDAc, <symbol>, 0x<address>); other segments must be equal.
  const isGet = (path: string) => {
    const segs = path.replace(/\/$/, "").split("/");
    return gets.some((t) => t.length === segs.length && t.every((s, i) => /^\{.+\}$/.test(s) || s === segs[i]));
  };
  for (const [rel, body] of Object.entries(files)) {
    if (/\{\{\s*\w+\s*\}\}/.test(body)) out.push(`${rel}: unfilled slot`);
    for (const re of aiPatterns) if (re.test(body)) out.push(`${rel}: matches ${re.source}`);
    // Every API path named anywhere (backticked route or URL) is a GET route of openapi.json, and no other method is named.
    for (const [, method] of body.matchAll(/`(POST|PUT|PATCH|DELETE) \//g)) out.push(`${rel}: names ${method}`);
    for (const [, path] of body.matchAll(/(\/v1\/[A-Za-z0-9_<>{}/.-]*)/g)) {
      if (!isGet(path!)) out.push(`${rel}: ${path} is not a GET route`);
    }
  }
  const skill = files[SKILL] ?? "";
  const name = /^---\nname: ([^\n]+)\ndescription: .+\n---\n/.exec(skill)?.[1];
  if (name !== CATALOG_SLUG) out.push(`SKILL.md name ${name}`);
  let cat: Record<string, unknown> = {};
  try {
    cat = JSON.parse(files[CATALOG] ?? "") as Record<string, unknown>;
  } catch {
    out.push("catalog.json is not JSON");
  }
  const sameKeys = (o: unknown, keys: string[]) =>
    !!o && typeof o === "object" && JSON.stringify(Object.keys(o).sort()) === JSON.stringify([...keys].sort());
  if (!sameKeys(cat, KEYS)) out.push("catalog.json keys");
  if (cat.schemaVersion !== 1) out.push("schemaVersion");
  if (cat.slug !== CATALOG_SLUG || cat.slug !== name) out.push(`slug ${String(cat.slug)}`);
  if (!sameKeys(cat.demo, DEMO_KEYS)) out.push("demo keys");
  if (!Array.isArray(cat.setup) || cat.setup.length < 3) out.push("setup steps");
  const install = cat.install as Record<string, string> | undefined;
  if (!sameKeys(install, INSTALL_KEYS) || install?.type !== "bankr") out.push("install");
  if (install?.repoPath !== CATALOG_SLUG) out.push("install.repoPath");
  if (!install?.command?.endsWith(`tree/main/${CATALOG_SLUG}`)) out.push("install.command");
  if (cat.logo !== "logo.svg" || !files[LOGO]?.startsWith("<svg")) out.push("logo");
  const row = files["README-row.md"] ?? "";
  if (!new RegExp(`^\\| \\[Pegang\\]\\(https://[^)]+\\) \\| \\[${CATALOG_SLUG}\\]\\(${CATALOG_SLUG}/\\) \\| [^|]+ \\|\\n$`).test(row)) {
    out.push("README row");
  }
  const pr = files["PR.md"] ?? "";
  if (!/^Add pegang skill: .+\n\n## /.test(pr) || /Co-Authored-By|Generated with/i.test(pr)) out.push("PR text");
  return out;
}

describe("Bankr catalog submission", () => {
  const built = bankrCatalogFiles(skillValues());

  it("the committed copy is what scripts/bankr/catalog.mjs writes now", () => {
    for (const [rel, body] of Object.entries(built)) expect(readFileSync(join(OUT, rel), "utf8"), rel).toBe(body);
    expect(built[LOGO]).toBe(readFileSync(logoSource(), "utf8"));
  });

  it("has the shape the catalog asks for, names only GET routes and says nothing about how it was made", () => {
    expect(problems(built)).toEqual([]);
  });

  it("fails on a slug that is not the folder name", () => {
    const cat = JSON.parse(built[CATALOG]!) as Record<string, unknown>;
    const bad = { ...built, [CATALOG]: JSON.stringify({ ...cat, slug: "pegang-x" }) };
    expect(problems(bad)).toContain("slug pegang-x");
  });

  it("fails on an unfilled slot and on a route that is not a GET", () => {
    const bad = { ...built, [SKILL]: built[SKILL]!.replace("https://", "{{publicUrl}}/x/") + "\n`POST /v1/ask`\n" };
    const found = problems(bad);
    expect(found).toContain(`${SKILL}: unfilled slot`);
    expect(found).toContain(`${SKILL}: names POST`);
    expect(found).toContain(`${SKILL}: /v1/ask is not a GET route`);
  });
});
