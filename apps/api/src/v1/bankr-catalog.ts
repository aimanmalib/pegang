// Files of the Bankr skills catalog submission (ADR 0050): the catalog folder pegang/ (SKILL.md, catalog.json, logo.svg), the one
// README table row and the pull request text. Built with the same skillMd() fill as /bankr/SKILL.md, so the copy cannot drift from
// what the API serves. scripts/bankr/catalog.mjs writes them to evidence/bankr-catalog/; a test compares the committed copy.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { configDir } from "../config.js";
import { skillMd, type SkillValues } from "./docs.js";

/** The catalog folder name, the slug in catalog.json and the name in the SKILL.md front matter. */
export const CATALOG_SLUG = "pegang";

/** The site mark (ADR 0023) is the catalog logo; it is copied, never redrawn. */
export const logoSource = (): string => resolve(configDir(), "..", "apps", "web", "public", "icon.svg");

/** Path (relative to evidence/bankr-catalog/) to file content. */
export function bankrCatalogFiles(v: SkillValues, dir?: string): Record<string, string> {
  return {
    [join(CATALOG_SLUG, "SKILL.md")]: skillMd(v, dir, "bankr"),
    [join(CATALOG_SLUG, "catalog.json")]: skillMd(v, dir, "bankrCatalog"),
    [join(CATALOG_SLUG, "logo.svg")]: readFileSync(logoSource(), "utf8"),
    "README-row.md": skillMd(v, dir, "bankrRow"),
    "PR.md": skillMd(v, dir, "bankrPr"),
  };
}
