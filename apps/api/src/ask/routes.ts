// POST /v1/ask (PRD 4.6.5): same-origin only, JSON { question }, limited per client IP per UTC day (higher with a pass
// session) and globally per day. Answers are never cached by browsers or Cloudflare.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { answerQuestion, type AnswerDeps } from "./answer.js";

export interface AskLimits {
  max_question_chars: number;
  per_ip_day_no_pass: number;
  per_ip_day_pass: number;
  global_day: number;
}

export interface AskRouteDeps {
  answer: AnswerDeps;
  limits: AskLimits;
  origin: string;
  ip: (req: FastifyRequest) => string;
  /** True when the request carries a wallet session whose wallet holds a Holder Pass. */
  hasPass: (req: FastifyRequest) => Promise<boolean>;
  nowS?: () => number;
  log?: (event: string, fields: Record<string, unknown>) => void;
}

/** Counts per UTC day; yesterday's keys are dropped when the day turns. */
export function dayCounter(nowS: () => number) {
  let day = -1;
  const counts = new Map<string, number>();
  return (key: string, max: number): boolean => {
    const d = Math.floor(nowS() / 86400);
    if (d !== day) {
      day = d;
      counts.clear();
    }
    const n = counts.get(key) ?? 0;
    if (n >= max) return false;
    counts.set(key, n + 1);
    return true;
  };
}

export function registerAskRoutes(app: FastifyInstance, d: AskRouteDeps): void {
  const count = dayCounter(d.nowS ?? (() => Math.floor(Date.now() / 1000)));
  app.post<{ Body: { question?: unknown } | null }>("/v1/ask", async (req, reply) => {
    reply.header("cache-control", "no-store");
    if (req.headers.origin !== d.origin) return reply.code(403).send({ error: "origin" });
    const question = req.body?.question;
    if (typeof question !== "string" || question.trim() === "") return reply.code(400).send({ error: "invalid_question" });
    if (question.length > d.limits.max_question_chars) return reply.code(400).send({ error: "too_long", max: d.limits.max_question_chars });
    const perIp = (await d.hasPass(req)) ? d.limits.per_ip_day_pass : d.limits.per_ip_day_no_pass;
    if (!count(`ip:${d.ip(req)}`, perIp)) return reply.code(429).send({ error: "limited" });
    if (!count("global", d.limits.global_day)) return reply.code(429).send({ error: "limited" });
    try {
      const a = await answerQuestion(d.answer, question.trim());
      d.log?.("ask", { lang: a.lang, refused: a.refused, sources: a.sources.length });
      return a;
    } catch (e) {
      d.log?.("ask_failed", { error: e instanceof Error ? e.message.slice(0, 120) : "error" });
      return reply.code(503).header("retry-after", "60").send({ error: "unavailable" });
    }
  });
}
