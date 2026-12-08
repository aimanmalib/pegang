// Relay routes (SP4a): POST /v1/pass/sepolia, POST /v1/follow/sepolia and POST /v1/receipt/sepolia need the inbox session
// cookie and the site's own Origin. Eligibility for the /pass page at /api/pass/sepolia/eligible/<address> (balances on
// Base mainnet, pass on Base Sepolia). Consent documents are public at /pass/consent/<holder>.json,
// /follow/consent/<address>-<token>.json and /api/consent/<hash>.json, byte for byte what the grant hashed.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { isAddress } from "viem";
import type { Hex } from "../engine/types.js";
import { cookieValue, type Sessions } from "../inbox/session.js";
import type { Voucher } from "../receipt/vouchers.js";
import type { Relay, RelayResult } from "./service.js";
import type { RelayStore } from "./store.js";

export interface RelayRouteDeps {
  relay: Relay;
  store: RelayStore;
  sessions: Sessions;
  cookie: string;
  origin: string;
  ip: (req: FastifyRequest) => string;
  /** Held monitored tokens on Base mainnet and the mirror pass id; for the /pass page. */
  eligible: (address: Hex) => Promise<{ block: string; passId: string | null; clubs: Hex[]; tokens: { address: Hex; symbol: string }[] }>;
  /** Unsigned-yet-uncollected receipt vouchers for the holder's mirror pass (receipt/vouchers.ts with the mirror domain). */
  vouchers?: ((address: Hex, token: Hex) => Promise<Voucher[] | null>) | undefined;
}

const noStore = (reply: FastifyReply) => reply.header("cache-control", "no-store");

function answer(reply: FastifyReply, r: RelayResult) {
  if (r.ok) return r;
  if (r.code === 429 || r.code === 503 || r.code === 409) reply.header("retry-after", r.code === 429 ? "3600" : "30");
  return reply.code(r.code).send({ error: r.error, ...(r.token ? { token: r.token } : {}) });
}

function consentReply(reply: FastifyReply, doc: string | null) {
  if (!doc) return reply.code(404).send({ error: "not_found" });
  return reply.header("content-type", "application/json; charset=utf-8").header("x-robots-tag", "noindex").header("cache-control", "no-cache").send(doc);
}

export function registerRelayRoutes(app: FastifyInstance, d: RelayRouteDeps): void {
  const proofOf = (req: FastifyRequest, reply: FastifyReply) => {
    noStore(reply);
    if (req.headers.origin !== d.origin) {
      void reply.code(403).send({ error: "origin" });
      return null;
    }
    const p = d.sessions.proofOf(cookieValue(req.headers.cookie, d.cookie));
    if (!p) void reply.code(401).send({ error: "signed_out" });
    return p;
  };

  app.get<{ Params: { address: string } }>("/api/pass/sepolia/eligible/:address", async (req, reply) => {
    noStore(reply);
    const a = req.params.address;
    if (!isAddress(a, { strict: false })) return reply.code(400).send({ error: "invalid_address" });
    try {
      return await d.eligible(a.toLowerCase() as Hex);
    } catch {
      return reply.code(503).header("retry-after", "30").send({ error: "unavailable" });
    }
  });

  app.post<{ Body: { tokens?: unknown } | null }>("/v1/pass/sepolia", async (req, reply) => {
    const p = proofOf(req, reply);
    if (!p) return reply;
    return answer(reply, await d.relay.pass(p, req.body?.tokens, d.ip(req)).catch(() => ({ ok: false, code: 503, error: "unavailable" }) as RelayResult));
  });

  app.post<{ Body: { token?: unknown; on?: unknown } | null }>("/v1/follow/sepolia", async (req, reply) => {
    const p = proofOf(req, reply);
    if (!p) return reply;
    return answer(reply, await d.relay.follow(p, req.body?.token, req.body?.on, d.ip(req)).catch(() => ({ ok: false, code: 503, error: "unavailable" }) as RelayResult));
  });

  app.post<{ Body: { token?: unknown; updateBlock?: unknown } | null }>("/v1/receipt/sepolia", async (req, reply) => {
    const p = proofOf(req, reply);
    if (!p) return reply;
    const { token, updateBlock } = req.body ?? {};
    if (typeof token !== "string" || !isAddress(token, { strict: false }) || typeof updateBlock !== "string" || !/^\d{1,20}$/.test(updateBlock)) {
      return reply.code(400).send({ error: "invalid" });
    }
    if (!d.vouchers) return reply.code(404).send({ error: "not_live" });
    try {
      const list = await d.vouchers(p.address, token.toLowerCase() as Hex);
      if (!list) return reply.code(403).send({ error: "no_pass" });
      const v = list.find((x) => x.updateBlock === updateBlock);
      if (!v) return reply.code(404).send({ error: "no_receipt" });
      if (v.collected || !v.signature || !v.deadline) return { ok: true, status: "existing", txid: null, consent: null };
      return answer(reply, await d.relay.receipt(p.address, { token: v.token, updateBlock: v.updateBlock, shareDeltaE18: v.shareDeltaE18, deadline: v.deadline, signature: v.signature }, d.ip(req)));
    } catch {
      return reply.code(503).header("retry-after", "60").send({ error: "unavailable" });
    }
  });

  app.get<{ Params: { file: string } }>("/pass/consent/:file", async (req, reply) => {
    const m = /^(0x[0-9a-fA-F]{40})\.json$/.exec(req.params.file);
    return consentReply(reply, m ? d.store.latestConsent("pass", m[1] as string, null) : null);
  });

  app.get<{ Params: { file: string } }>("/follow/consent/:file", async (req, reply) => {
    const m = /^(0x[0-9a-fA-F]{40})-(0x[0-9a-fA-F]{40})\.json$/.exec(req.params.file);
    return consentReply(reply, m ? d.store.latestConsent("follow", m[1] as string, m[2] as string) : null);
  });

  app.get<{ Params: { file: string } }>("/api/consent/:file", async (req, reply) => {
    const m = /^(0x[0-9a-fA-F]{64})\.json$/.exec(req.params.file);
    return consentReply(reply, m ? d.store.consentByHash(m[1] as string) : null);
  });
}
