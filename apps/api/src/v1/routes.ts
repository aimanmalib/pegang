// Public read API (PRD 4.7): GET /v1/tokens, /v1/token/<symbol|address>, /v1/multiplier/<symbol>, /v1/notices?since=<id>,
// plus /openapi.json, /skill.md and /bankr/SKILL.md. GET /v1/* answers any origin (CORS) and is limited per client IP per minute; the hook
// covers the /v1 GET routes registered elsewhere too (/v1/wallet, /v1/stats). POST /v1/receipt stays same-origin.
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db } from "../engine/db.js";
import { hasNoticeTables, noticesSince } from "../agent/store.js";
import { minuteLimiter } from "../wallet/lookup.js";
import { noticeView } from "../web/notices.js";
import { tokenDetail, tokenList } from "../web/read.js";
import type { X402Gate } from "../x402/gate.js";

export interface ApiLimits {
  per_ip_per_minute: number;
  notices_max: number;
}

export interface V1Deps {
  db: Db;
  limits: ApiLimits;
  ip: (req: FastifyRequest) => string;
  nowS: () => number;
  publicUrl: string;
  explorer: string;
  openapi: () => unknown;
  skill: () => string;
  bankrSkill: () => string;
  /** Optional x402 past the free limit (ADR 0064): a request past it is offered payment (HTTP 402) instead of 429. */
  x402?: X402Gate | undefined;
}

const isV1Get = (req: FastifyRequest) => (req.method === "GET" || req.method === "HEAD") && req.url.startsWith("/v1/");

export function registerV1Routes(app: FastifyInstance, d: V1Deps): void {
  const limited = minuteLimiter(d.limits.per_ip_per_minute, () => d.nowS() * 1000);

  app.addHook("onRequest", async (req, reply) => {
    if (!isV1Get(req)) return;
    reply.header("access-control-allow-origin", "*");
    if (d.x402?.paidInner(req)) return;
    const r = limited(d.ip(req));
    if (!r.ok && d.x402?.offer(req)) {
      reply.header("retry-after", String(r.retryAfterS));
      return;
    }
    if (!r.ok) return reply.code(429).header("retry-after", String(r.retryAfterS)).send({ error: "limited", retryAfterS: r.retryAfterS });
  });

  app.get("/v1/tokens", async () => tokenList(d.db, d.nowS()));

  app.get<{ Params: { id: string } }>("/v1/token/:id", async (req, reply) => {
    const t = tokenDetail(d.db, req.params.id, d.nowS());
    return t ?? reply.code(404).send({ error: "unknown_token" });
  });

  app.get<{ Params: { symbol: string } }>("/v1/multiplier/:symbol", async (req, reply) => {
    const t = tokenDetail(d.db, req.params.symbol, d.nowS());
    if (!t) return reply.code(404).send({ error: "unknown_token" });
    const { address, symbol, multiplier, readBlock, readAt, pending, changes } = t;
    return { address, symbol, multiplier, readBlock, readAt, pending, changes };
  });

  app.get<{ Querystring: { since?: string } }>("/v1/notices", async (req, reply) => {
    const raw = req.query.since ?? "0";
    if (!/^\d{1,12}$/.test(raw)) return reply.code(400).send({ error: "invalid_since" });
    const since = Number(raw);
    const rows = hasNoticeTables(d.db) ? noticesSince(d.db, since, d.limits.notices_max) : [];
    const notices = rows.map((n) => noticeView(n, d));
    return { since, next: notices.at(-1)?.id ?? since, notices };
  });

  app.get("/openapi.json", async (_req, reply) => reply.header("access-control-allow-origin", "*").send(d.openapi()));

  const markdown = (path: string, body: () => string) =>
    app.get(path, async (_req, reply) =>
      reply.header("access-control-allow-origin", "*").header("content-type", "text/markdown; charset=utf-8").send(body()),
    );
  markdown("/skill.md", d.skill);
  markdown("/bankr/SKILL.md", d.bankrSkill);
}
