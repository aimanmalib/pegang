// Rules around the model (PRD 4.6.5, K9): refuse advice, price predictions, tax/legal and prompt-injection questions before
// any model call, pick the answer language, and replace any answer that contains a forbidden phrase. Patterns live in
// limits.json (ask.guard, ask.ms_markers, ask.answer_guard, language.forbiddenPhrases); refusal texts in config/i18n.
import type { Lang } from "../config.js";

export type RefusalKind = "advice" | "prediction" | "tax_legal" | "injection";
export const REFUSAL_ORDER: RefusalKind[] = ["injection", "tax_legal", "prediction", "advice"];

export type GuardPatterns = Record<RefusalKind, string[]>;

export interface Guard {
  refuse(question: string): RefusalKind | null;
  language(question: string): Lang;
  /** True when the model's answer contains a forbidden phrase (advice or rights wording) or a buy, sell or hold recommendation. */
  unsafe(answer: string): boolean;
}

export function makeGuard(patterns: GuardPatterns, msMarkers: string[], forbidden: string[], answerPatterns: string[] = []): Guard {
  const compiled = REFUSAL_ORDER.map((kind) => ({ kind, res: patterns[kind].map((p) => new RegExp(p, "i")) }));
  const markers = new Set(msMarkers.map((m) => m.toLowerCase()));
  const banned = forbidden.map((f) => f.toLowerCase());
  const recommends = answerPatterns.map((p) => new RegExp(p, "i"));
  return {
    refuse(question) {
      const q = question.normalize("NFKC").replace(/\s+/g, " ");
      return compiled.find((c) => c.res.some((r) => r.test(q)))?.kind ?? null;
    },
    language(question) {
      const ws = question.toLowerCase().match(/[a-z]+/g) ?? [];
      const hits = ws.filter((w) => markers.has(w)).length;
      return hits >= 2 || (ws.length > 0 && hits / ws.length >= 0.2) ? "ms" : "en";
    },
    unsafe(answer) {
      const a = answer.toLowerCase();
      return banned.some((b) => a.includes(b)) || recommends.some((r) => r.test(answer.normalize("NFKC")));
    },
  };
}
