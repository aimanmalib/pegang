// One Tanya Pegang answer: guard first (no model call for refused questions), then the model with read-only tools for at
// most max_tool_rounds rounds, then the forbidden-phrase check on the final text. Sources = URLs of snippets the model read.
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
}

export interface AskAnswer {
  lang: Lang;
  answer: string;
  refused: RefusalKind | "output" | null;
  sources: string[];
}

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
      final = (msg.content ?? "").trim();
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
