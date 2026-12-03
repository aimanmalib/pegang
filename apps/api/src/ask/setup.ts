// Wiring for Tanya Pegang: limits and guard patterns from limits.json, texts from config/i18n, snippets from content/kb,
// the gateway address and key from the container environment (PEGANG_LLM_BASE_URL, PEGANG_LLM_API_KEY; never logged).
import { join } from "node:path";
import { loadConfig, loadMessages, type Lang } from "../config.js";
import { contentDir } from "../v1/docs.js";
import type { AnswerDeps, AskTexts } from "./answer.js";
import { makeGuard, type GuardPatterns } from "./guard.js";
import { loadKb } from "./kb.js";
import { gatewayChat, type Chat } from "./llm.js";
import type { AskLimits } from "./routes.js";
import type { ToolDeps } from "./tools.js";

export interface AskConfig extends AskLimits {
  model: string;
  timeout_s: number;
  max_answer_tokens: number;
  max_tool_rounds: number;
  kb_top: number;
  tool_result_chars: number;
  events_notices: number;
  guard: GuardPatterns;
  ms_markers: string[];
  answer_guard: string[];
  /** (from, to) pairs applied to model answers before the checks: the site's punctuation (no long dashes). */
  answer_replace: [string, string][];
}

export const askConfig = () => loadConfig<{ ask: AskConfig }>("limits").ask;

export function askTexts(lang: Lang): AskTexts {
  const m = loadMessages(lang) as { ask: { system: string; languageName: string }; refusal: AskTexts["refusal"] };
  return { system: m.ask.system, languageName: m.ask.languageName, refusal: m.refusal };
}

/** The production chat client, or null when the gateway address or key is missing (Tanya Pegang then stays off). */
export function envChat(cfg: AskConfig, env: NodeJS.ProcessEnv = process.env): Chat | null {
  const baseUrl = env.PEGANG_LLM_BASE_URL;
  const apiKey = env.PEGANG_LLM_API_KEY;
  if (!baseUrl || !apiKey) return null;
  return gatewayChat({ baseUrl, apiKey, model: cfg.model, timeoutS: cfg.timeout_s, maxTokens: cfg.max_answer_tokens });
}

export function answerDeps(cfg: AskConfig, chat: Chat, tools: Omit<ToolDeps, "kb" | "kbTop" | "maxChars" | "siteUrl">): AnswerDeps {
  const limits = loadConfig<{ language: { forbiddenPhrases: string[] }; web: { public_url: string } }>("limits");
  const forbidden = limits.language.forbiddenPhrases;
  return {
    guard: makeGuard(cfg.guard, cfg.ms_markers, forbidden, cfg.answer_guard),
    chat,
    tools: { ...tools, kb: loadKb(join(contentDir(), "kb")), kbTop: cfg.kb_top, maxChars: cfg.tool_result_chars, siteUrl: new URL(limits.web.public_url).origin },
    texts: { en: askTexts("en"), ms: askTexts("ms") },
    maxRounds: cfg.max_tool_rounds,
    replace: cfg.answer_replace,
  };
}
