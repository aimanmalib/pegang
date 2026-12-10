// Mini app notification routes (J2m, ADR 0067), registered only while flags.json miniapp_notify is on.
// POST <webhook_path>    host events (JSON Farcaster Signature, jfs.ts): save or drop that host's notification token.
// GET /miniapp/me        Quick Auth bearer: the fid's followed symbols and whether a host token is stored.
// POST /miniapp/follows  Quick Auth bearer, { symbol, on }: follow or unfollow one monitored token here.
// DELETE /miniapp/me     Quick Auth bearer: delete every row stored for the fid (tokens, follows, counts).
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { verifyEvent, type KeyActive } from "./jfs.js";
import { bearer, quickAuthFid, type Jwks } from "./quick-auth.js";
import type { MiniappStore } from "./store.js";

export interface MiniappNotifyRoutes {
  webhookPath: string;
  store: MiniappStore;
  keyActive: KeyActive;
  jwks: Jwks;
  issuer: string;
  /** This site's host name: the Quick Auth `aud`. */
  domain: string;
  allowed: (url: string) => boolean;
  /** Monitored tokens: lower-case address → symbol. */
  tokens: () => Record<string, { symbol: string }>;
  limits: { max_follows: number; per_ip_per_minute: number; body_bytes: number };
  ip: (req: FastifyRequest) => string;
  nowS?: () => number;
  log?: (event: string, data: Record<string, unknown>) => void;
}

export function registerMiniappNotify(app: FastifyInstance, d: MiniappNotifyRoutes): void {
  const nowS = d.nowS ?? (() => Math.floor(Date.now() / 1000));
  const hits = new Map<string, { minute: number; n: number }>();
  const limited = (req: FastifyRequest, reply: FastifyReply): boolean => {
    const minute = Math.floor(nowS() / 60);
    const ip = d.ip(req);
    const h = hits.get(ip);
    const n = h && h.minute === minute ? h.n + 1 : 1;
    if (hits.size > 10_000) hits.clear();
    hits.set(ip, { minute, n });
    if (n <= d.limits.per_ip_per_minute) return false;
    void reply.code(429).header("retry-after", "60").header("cache-control", "no-store").send({ error: "limited" });
    return true;
  };
  const opts = { bodyLimit: d.limits.body_bytes };

  /** The fid of a valid Quick Auth token, or null after a 401/503 reply. */
  const fidOf = async (req: FastifyRequest, reply: FastifyReply): Promise<number | null> => {
    const token = bearer(req.headers.authorization);
    let fid: number | null;
    try {
      fid = token ? await quickAuthFid(token, { issuer: d.issuer, domain: d.domain, jwks: d.jwks, nowS }) : null;
    } catch {
      await reply.code(503).header("retry-after", "30").send({ error: "auth_unavailable" });
      return null;
    }
    if (fid === null) await reply.code(401).send({ error: "auth" });
    return fid;
  };

  const symbols = (fid: number) => {
    const map = d.tokens();
    return d.store.follows(fid).map((a) => map[a]?.symbol).filter((s): s is string => Boolean(s));
  };

  app.post(d.webhookPath, opts, async (req, reply) => {
    reply.header("cache-control", "no-store");
    if (limited(req, reply)) return reply;
    let v: Awaited<ReturnType<typeof verifyEvent>>;
    try {
      v = await verifyEvent(req.body, d.keyActive);
    } catch {
      return reply.code(503).header("retry-after", "30").send({ error: "registry_unavailable" });
    }
    if (!v.ok) return reply.code(v.reason === "signature" || v.reason === "app_key" ? 401 : 400).send({ error: v.reason });
    const e = v.event;
    if (e.event === "miniapp_added" || e.event === "notifications_enabled") {
      if (e.notificationDetails) {
        if (!d.allowed(e.notificationDetails.url)) return reply.code(400).send({ error: "notification_host" });
        d.store.saveToken(v.fid, v.appKey, e.notificationDetails.url, e.notificationDetails.token, new Date(nowS() * 1000).toISOString());
      }
    } else {
      d.store.dropHost(v.fid, v.appKey);
    }
    d.log?.("miniapp_event", { event: e.event });
    return { ok: true };
  });

  app.get("/miniapp/me", async (req, reply) => {
    reply.header("cache-control", "no-store");
    if (limited(req, reply)) return reply;
    const fid = await fidOf(req, reply);
    if (fid === null) return reply;
    return { fid, follows: symbols(fid), notifications: d.store.hasToken(fid) };
  });

  app.post<{ Body: { symbol?: unknown; on?: unknown } }>("/miniapp/follows", opts, async (req, reply) => {
    reply.header("cache-control", "no-store");
    if (limited(req, reply)) return reply;
    const fid = await fidOf(req, reply);
    if (fid === null) return reply;
    const { symbol, on } = req.body ?? {};
    if (typeof symbol !== "string" || typeof on !== "boolean") return reply.code(400).send({ error: "body" });
    const entry = Object.entries(d.tokens()).find(([, t]) => t.symbol.toLowerCase() === symbol.toLowerCase());
    if (!entry) return reply.code(404).send({ error: "unknown_symbol" });
    if (!d.store.setFollow(fid, entry[0], on, d.limits.max_follows)) return reply.code(409).send({ error: "too_many", max: d.limits.max_follows });
    return { fid, follows: symbols(fid), notifications: d.store.hasToken(fid) };
  });

  app.delete("/miniapp/me", async (req, reply) => {
    reply.header("cache-control", "no-store");
    if (limited(req, reply)) return reply;
    const fid = await fidOf(req, reply);
    if (fid === null) return reply;
    return { removed: d.store.forget(fid) };
  });
}
