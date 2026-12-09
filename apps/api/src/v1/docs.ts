// API documents (PRD 4.7): /openapi.json, /skill.md and /bankr/SKILL.md come from content/api/ and get the public URL, limits and contract
// addresses filled in at start. The text lives in content/, not in code.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { configDir } from "../config.js";

/** Repository content/ directory: next to config/ in the repo and in the image. */
export const contentDir = (): string => resolve(configDir(), "..", "content");

export interface SkillValues {
  publicUrl: string;
  chainId: number;
  perMinute: number;
  /** Contract addresses; null until the mainnet deploy. */
  pass: string | null;
  agent: string | null;
  builderCode: string;
  builderSuffix: string;
  disclaimer: string;
  /** Text shown in place of an address that is not deployed yet. */
  notDeployed: string;
}

export type OpenApi = { servers: { url: string }[]; paths: Record<string, Record<string, unknown>>; "x-rate-limit": { per_ip_per_minute: number } } & Record<string, unknown>;

export function openApi(publicUrl: string, perMinute: number, dir = contentDir()): OpenApi {
  const doc = JSON.parse(readFileSync(join(dir, "api", "openapi.json"), "utf8")) as OpenApi;
  return { ...doc, servers: [{ url: publicUrl }], "x-rate-limit": { per_ip_per_minute: perMinute } };
}

/** Agent documents built from the same values: the full skill, the read-only Bankr skill (PH 8.2 #7) and the files of its
 * catalog submission (catalog.json, the README table row and the pull request text; ADR 0050). */
export const SKILL_FILES = {
  skill: join("api", "skill.md"),
  bankr: join("bankr", "pegang", "SKILL.md"),
  bankrCatalog: join("bankr", "pegang", "catalog.json"),
  bankrRow: join("bankr", "catalog", "README-row.md"),
  bankrPr: join("bankr", "catalog", "PR.md"),
} as const;
export type SkillFile = keyof typeof SKILL_FILES;

/** Fills {{name}} slots; an unknown slot is an error so a typo in the template cannot reach the page. */
export function skillMd(v: SkillValues, dir = contentDir(), file: SkillFile = "skill"): string {
  const path = SKILL_FILES[file];
  const template = readFileSync(join(dir, path), "utf8");
  const values: Record<string, string> = {
    publicUrl: v.publicUrl,
    chainId: String(v.chainId),
    perMinute: String(v.perMinute),
    pass: v.pass ?? v.notDeployed,
    agent: v.agent ?? v.notDeployed,
    builderCode: v.builderCode,
    builderSuffix: v.builderSuffix,
    disclaimer: v.disclaimer,
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => {
    const value = values[name];
    if (value === undefined) throw new Error(`${path}: unknown slot ${name}`);
    return value;
  });
}
