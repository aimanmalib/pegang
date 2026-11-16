// POST /v1/receipt (PRD 4.7): signed-in wallets only (the inbox session cookie), same-origin only, limited per IP.
// Returns the domain the vouchers are signed for and one voucher per distribution held; the wallet sends collect() itself.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { isAddress } from "viem";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import { cookieValue, type Sessions } from "../inbox/session.js";
import { minuteLimiter } from "../wallet/lookup.js";
import { vouchersFor, type ReceiptDeps, type ReceiptLimits } from "./vouchers.js";

export interface ReceiptRouteDeps {
  db: Db;
  sessions: Sessions;
  cookie: string;
  origin: string;
  receipt: ReceiptDeps;
  limits: ReceiptLimits;
  ip: (req: FastifyRequest) => string;
  nowS?: (() => number) | undefined;
}

export function registerReceiptRoutes(app: FastifyInstance, d: ReceiptRouteDeps): void {
  const nowS = d.nowS ?? (() => Math.floor(Date.now() / 1000));
  const limited = minuteLimiter(d.limits.per_ip_per_minute, () => nowS() * 1000);

  app.post<{ Body: { token?: unknown } | null }>("/v1/receipt", async (req, reply) => {
    reply.header("cache-control", "no-store");
    if (req.headers.origin !== d.origin) return reply.code(403).send({ error: "origin" });
    const address = d.sessions.addressOf(cookieValue(req.headers.cookie, d.cookie));
    if (!address) return reply.code(401).send({ error: "signed_out" });
    const token = req.body?.token;
    if (token !== undefined && (typeof token !== "string" || !isAddress(token, { strict: false }))) {
      return reply.code(400).send({ error: "invalid_token" });
    }
    const r = limited(d.ip(req));
    if (!r.ok) return reply.code(429).header("retry-after", String(r.retryAfterS)).send({ error: "limited" });
    try {
      const { pass, receipts } = await vouchersFor(d.db, d.receipt, d.limits, address, nowS(), token as Hex | undefined);
      if (!pass) return reply.code(403).send({ error: "no_pass" });
      return { address, domain: d.receipt.domain, receipts };
    } catch {
      return reply.code(503).header("retry-after", "60").send({ error: "unavailable" });
    }
  });
}
