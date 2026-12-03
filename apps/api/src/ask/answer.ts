// One Tanya Pegang answer: guard first (no model call for refused questions), then the model with read-only tools for at
// most max_tool_rounds rounds, then the forbidden-phrase check on the final text. Sources = URLs of the snippets and the token and notice pages the tools read.
import type { Lang } from "../config.js";
import type { Guard, RefusalKind } from "./guard.js";
import type { Chat, ChatMessage } from "./llm.js";
import { runTool, TOOL_SPECS, type ToolDeps } from "./tools.js";

export interface AskTexts {
  system: string;
  languageName: string;
  refusal: Record<RefusalKind | "output", string>;
}

export interface AnswerDeps {
  guard: Guard;
  chat: Chat;
  tools: ToolDeps;
  texts: Record<Lang, AskTexts>;
  maxRounds: number;
  /** (from, to) pairs applied to the model's final text before the checks. */
  replace?: [string, string][];
}

export interface AskAnswer {
  lang: Lang;
  answer: string;
  refused: RefusalKind | "output" | null;
  sources: string[];
}

/** The model's final text with each (from, to) pair replaced everywhere, trimmed. */
export const tidy = (text: string, pairs: [string, string][]): string =>
  pairs.reduce((s, [from, to]) => s.split(from).join(to), text).trim();

/** `uiLang` is the language the caller's UI is in; without it the language is guessed by guard.language() (a heuristic). */
export async function answerQuestion(d: AnswerDeps, question: string, uiLang?: Lang): Promise<AskAnswer> {
  const lang = uiLang ?? d.guard.language(question);
  const t = d.texts[lang];
  const kind = d.guard.refuse(question);
  if (kind) return { lang, answer: t.refusal[kind], refused: kind, sources: [] };

  const messages: ChatMessage[] = [
    { role: "system", content: t.system.replace("{language}", t.languageName) },
    { role: "user", content: question },
  ];
  const sources = new Set<string>();
  let final: string | null = null;
  for (let round = 0; round <= d.maxRounds && final === null; round += 1) {
    const msg = await d.chat(messages, round < d.maxRounds ? TOOL_SPECS : []);
    const calls = msg.tool_calls ?? [];
    if (calls.length === 0 || round === d.maxRounds) {
      final = tidy(msg.content ?? "", d.replace ?? []);
      break;
    }
    messages.push({ role: "assistant", content: msg.content ?? null, tool_calls: calls });
    for (const c of calls) {
      const out = await runTool(d.tools, c.function.name, c.function.arguments);
      out.sources.forEach((s) => sources.add(s));
      messages.push({ role: "tool", tool_call_id: c.id, content: out.text });
    }
  }
  if (!final || d.guard.unsafe(final)) return { lang, answer: t.refusal.output, refused: "output", sources: [] };
  return { lang, answer: final, refused: null, sources: [...sources] };
}
