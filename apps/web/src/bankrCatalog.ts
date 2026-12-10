// BK3: the catalog status line on /bankr. The PR link and its state come from config/bip.json bankrSkill (written when the PR is
// opened or merged); the words come from config/i18n bankrPage.catalog. An unknown state (closed, missing) shows no line, so the
// page never says more than the PR shows.
import { bankrSkill } from "../../../config/bip.json";

export type CatalogState = "open" | "merged";
export type CatalogTexts = Record<CatalogState, string>;
export interface CatalogSkill {
  prUrl?: string | undefined;
  state?: string | undefined;
}

export function catalogLine(skill: CatalogSkill | undefined, texts: CatalogTexts): { text: string; url: string } | null {
  const state = skill?.state;
  if (state !== "open" && state !== "merged") return null;
  if (typeof skill?.prUrl !== "string" || !/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+$/.test(skill.prUrl)) return null;
  return { text: texts[state], url: skill.prUrl };
}

export const configuredSkill: CatalogSkill = { prUrl: bankrSkill.prUrl, state: bankrSkill.state };
