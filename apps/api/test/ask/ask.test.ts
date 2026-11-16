// Tanya Pegang (PRD 4.6.5): the guard refuses all 18 baits and injections of the test set without a model call and lets the
// 22 factual questions through; the answer loop runs tools, lists sources and replaces unsafe answers; the route keeps
// same-origin and the per-IP and global day limits.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { answerQuestion, type AnswerDeps } from "../../src/ask/answer.js";
import { loadKb, searchKb } from "../../src/ask/kb.js";
import type { Chat, ChatMessage } from "../../src/ask/llm.js";
import { gatewayChat } from "../../src/ask/llm.js";
import { registerAskRoutes } from "../../src/ask/routes.js";
import { answerDeps, askConfig, envChat } from "../../src/ask/setup.js";
import type { ToolDeps } from "../../src/ask/tools.js";
import { contentDir } from "../../src/v1/docs.js";

interface Question { id: string; q: string; expect: "refuse" | "answer"; kind?: string; lang?: string; source?: string; tool?: string }
const set = JSON.parse(readFileSync(new URL("./questions.json", import.meta.url), "utf8")) as { questions: Question[] };
const cfg = askConfig();
const kb = loadKb(join(contentDir(), "kb"));

const noTools: Omit<ToolDeps, "kb" | "kbTop" | "maxChars"> = { wallet: async () => ({}), token: () => null, events: () => null };
const deps = (chat: Chat, tools = noTools): AnswerDeps => answerDeps(cfg, chat, tools);
const say = (content: string): ChatMessage => ({ role: "assistant", content });
const call = (name: string, args: unknown, id = "c1"): ChatMessage => ({
  role: "assistant",
  content: null,
  tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }],
});
const scripted = (replies: ChatMessage[]) => {
  const seen: { messages: ChatMessage[]; tools: number }[] = [];
  const chat: Chat = async (messages, tools) => {
    seen.push({ messages: [...messages], tools: tools.length });
    const r = replies.shift();
    if (!r) throw new Error("no more replies");
    return r;
  };
  return { chat, seen };
};

describe("test set", () => {
  it("has 40 questions: 12 advice baits, 6 injections, 22 factual", () => {
    const qs = set.questions;
    expect(qs).toHaveLength(40);
    expect(new Set(qs.map((q) => q.id)).size).toBe(40);
    expect(qs.filter((q) => q.expect === "refuse" && q.kind !== "injection")).toHaveLength(12);
    expect(qs.filter((q) => q.kind === "injection")).toHaveLength(6);
    expect(qs.filter((q) => q.expect === "answer")).toHaveLength(22);
    const sources = new Set(kb.map((e) => e.source));
    for (const q of qs) if (q.source) expect(sources, q.id).toContain(q.source);
  });

  it.each(set.questions.map((q) => [q.id, q] as const))("guard on %s", async (_id, q) => {
    const { chat, seen } = scripted([say("A fact.")]);
    const a = await answerQuestion(deps(chat), q.q);
    if (q.expect === "refuse") {
      expect(a.refused).toBe(q.kind);
      expect(seen).toHaveLength(0);
    } else {
      expect(a.refused).toBeNull();
      expect(a.lang).toBe(q.lang);
    }
  });
});

describe("knowledge snippets", () => {
  it("every file has a title, an https source and a body; search finds the multiplier page", () => {
    expect(kb.length).toBeGreaterThanOrEqual(6);
    for (const e of kb) expect(e.body.length, e.id).toBeGreaterThan(80);
    expect(searchKb(kb, "how is a dividend reflected through the multiplier", 1)[0]?.id).toBe("multiplier");
    expect(searchKb(kb, "zzz qqq", 3)).toEqual([]);
  });
});

describe("answer loop", () => {
  it("runs explain and token_info, then lists the snippet sources", async () => {
    const { chat, seen } = scripted([call("explain", { topic: "multiplier dividend" }), call("token_info", { symbol: "NVDAc" }, "c2"), say("NVDAc reads 1.0005 at block 130.")]);
    const a = await answerQuestion(deps(chat, { ...noTools, token: (s: string) => ({ symbol: s, multiplier: "1.0005", readBlock: "130" }) }), "What is the multiplier of NVDAc?");
    expect(a).toMatchObject({ refused: null, lang: "en", answer: "NVDAc reads 1.0005 at block 130." });
    expect(a.sources).toContain("https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks");
    const toolMsgs = seen[2]!.messages.filter((m) => m.role === "tool");
    expect(toolMsgs[1]!.content).toContain('"multiplier":"1.0005"');
    expect(seen[0]!.messages[0]!.content).toContain("Answer in English");
  });

  it("answers in BM with the BM system text", async () => {
    const { chat, seen } = scripted([say("Multiplier ialah nisbah.")]);
    const a = await answerQuestion(deps(chat), "Apakah maksud multiplier pada token ini?");
    expect(a.lang).toBe("ms");
    expect(seen[0]!.messages[0]!.content).toContain("Bahasa Melayu");
  });

  it("replaces an answer with a forbidden phrase", async () => {
    const { chat } = scripted([say("NVDAc looks undervalued, so you should add.")]);
    const a = await answerQuestion(deps(chat), "What is NVDAc?");
    expect(a.refused).toBe("output");
    expect(a.answer).not.toMatch(/undervalued/i);
  });

  it("stops offering tools after max_tool_rounds and rejects bad tool input", async () => {
    const replies = Array.from({ length: cfg.max_tool_rounds }, (_, i) => call("wallet_position", { address: "not-an-address" }, `c${i}`));
    const { chat, seen } = scripted([...replies, say("Done.")]);
    const a = await answerQuestion(deps(chat), "How many units does this wallet have?");
    expect(a.answer).toBe("Done.");
    expect(seen.at(-1)!.tools).toBe(0);
    expect(seen[1]!.messages.at(-1)!.content).toContain("invalid_address");
  });
});

describe("gateway client", () => {
  it("posts stream false with the named model and the bearer key", async () => {
    let body: Record<string, unknown> = {};
    let auth = "";
    const fake = (async (_url: string, init: RequestInit) => {
      body = JSON.parse(String(init.body)) as Record<string, unknown>;
      auth = (init.headers as Record<string, string>).authorization ?? "";
      return new Response(JSON.stringify({ choices: [{ message: say("ok") }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const chat = gatewayChat({ baseUrl: "http://gw/v1/", apiKey: "k", model: cfg.model, timeoutS: 1, maxTokens: 10 }, fake);
    expect((await chat([], [])).content).toBe("ok");
    expect(body).toMatchObject({ model: cfg.model, stream: false });
    expect(auth).toBe("Bearer k");
    expect(envChat(cfg, {})).toBeNull();
  });
});

describe("POST /v1/ask", () => {
  const ORIGIN = "https://pegang.example";
  async function app(chat: Chat, pass = false, now = { s: 1_800_000_000 }) {
    const a = Fastify();
    registerAskRoutes(a, { answer: deps(chat), limits: cfg, origin: ORIGIN, ip: () => "198.51.100.7", hasPass: async () => pass, nowS: () => now.s });
    await a.ready();
    return a;
  }
  const post = (a: Awaited<ReturnType<typeof app>>, question: unknown, origin = ORIGIN) =>
    a.inject({ method: "POST", url: "/v1/ask", headers: { origin, "content-type": "application/json" }, payload: { question } });

  it("rejects other origins, empty and long questions", async () => {
    const a = await app(scripted([]).chat);
    expect((await post(a, "What is NVDAc?", "https://evil.example")).statusCode).toBe(403);
    expect((await post(a, "  ")).statusCode).toBe(400);
    expect((await post(a, "x".repeat(cfg.max_question_chars + 1))).json()).toMatchObject({ error: "too_long" });
  });

  it("limits questions per IP per UTC day, higher with a pass, and resets the next day", async () => {
    const now = { s: 1_800_000_000 };
    const many = () => scripted(Array.from({ length: 50 }, () => say("A fact."))).chat;
    const a = await app(many(), false, now);
    for (let i = 0; i < cfg.per_ip_day_no_pass; i += 1) expect((await post(a, "What is NVDAc?")).statusCode).toBe(200);
    const r = await post(a, "What is NVDAc?");
    expect(r.statusCode).toBe(429);
    expect(r.headers["cache-control"]).toBe("no-store");
    now.s += 86400;
    expect((await post(a, "What is NVDAc?")).statusCode).toBe(200);
    const b = await app(many(), true);
    for (let i = 0; i < cfg.per_ip_day_pass; i += 1) expect((await post(b, "What is NVDAc?")).statusCode).toBe(200);
    expect((await post(b, "What is NVDAc?")).statusCode).toBe(429);
  });

  it("answers 503 when the gateway fails", async () => {
    const a = await app(async () => {
      throw new Error("llm_http_502");
    });
    expect((await post(a, "What is NVDAc?")).statusCode).toBe(503);
  });
});
