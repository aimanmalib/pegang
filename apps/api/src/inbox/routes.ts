// Inbox routes (PRD 4.6.3, 4.8 /inbox): sign in with a wallet, read personal briefings, notification settings and
// "delete my data". State-changing requests must come from the site's own origin; the cookie is HttpOnly + SameSite=Strict.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { isAddress } from "viem";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import { minuteLimiter } from "../wallet/lookup.js";
import { briefingsFor, type BriefingDeps, type BriefingLimits } from "./briefing.js";
import { cookieValue, sessionCookie, type Sessions, type SessionLimits } from "./session.js";

export interface InboxDeps {
  db: Db;
  sessions: Sessions;
  briefing: BriefingDeps;
  limits: SessionLimits & BriefingLimits;
  origin: string;
  /** Client IP as resolved by the server (trusted proxy rules). */
  ip: (req: FastifyRequest) => string;
  nowS?: () => number;
}

export interface Prefs {
  lang: "en" | "ms";
  kinds: number[];
}

const noStore = (reply: FastifyReply) => reply.header("cache-control", "no-store");

export function registerInboxRoutes(app: FastifyInstance, d: InboxDeps): void {
  const nowS = d.nowS ?? (() => Math.floor(Date.now() / 1000));
  const limited = minuteLimiter(d.limits.nonces_per_ip_per_minute, () => nowS() * 1000);
  const secure = d.origin.startsWith("https://");
  const token = (req: FastifyRequest) => cookieValue(req.headers.cookie, d.limits.cookie);
  const clear = (reply: FastifyReply) => reply.header("set-cookie", sessionCookie(d.limits.cookie, "", 0, secure));
  const defaults: Prefs = { lang: "en", kinds: d.limits.kinds };
  const prefsOf = (a: Hex) => ({ ...defaults, ...(d.sessions.prefs<Partial<Prefs>>(a) ?? {}) });

  // Cross-site writes are refused: a browser always sends Origin on POST/PUT/DELETE fetches.
  app.addHook("onRequest", async (req, reply) => {
    if (!req.url.startsWith("/api/session") && !req.url.startsWith("/api/inbox")) return;
    if (req.method === "GET" || req.method === "HEAD") return;
    if (req.headers.origin !== d.origin) return reply.code(403).send({ error: "origin" });
  });

  app.get("/api/session", async (req, reply) => {
    noStore(reply);
    return { address: d.sessions.addressOf(token(req)) };
  });

  app.post<{ Body: { address?: unknown } }>("/api/session/nonce", async (req, reply) => {
    noStore(reply);
    const a = req.body?.address;
    if (typeof a !== "string" || !isAddress(a, { strict: false })) return reply.code(400).send({ error: "invalid_address" });
    const r = limited(d.ip(req));
    if (!r.ok) return reply.code(429).header("retry-after", String(r.retryAfterS)).send({ error: "limited" });
    const message = d.sessions.challenge(a as Hex);
    if (!message) return reply.code(503).header("retry-after", "60").send({ error: "busy" });
    return { message };
  });

  app.post<{ Body: { message?: unknown; signature?: unknown } }>("/api/session", async (req, reply) => {
    noStore(reply);
    const { message, signature } = req.body ?? {};
    if (typeof message !== "string" || typeof signature !== "string" || message.length > 2000) return reply.code(400).send({ error: "invalid" });
    const r = await d.sessions.signIn(message, signature as Hex);
    if (!r.ok) return reply.code(401).send({ error: r.reason });
    reply.header("set-cookie", sessionCookie(d.limits.cookie, r.token, r.expiresAt - nowS(), secure));
    return { address: r.address };
  });

  app.delete("/api/session", async (req, reply) => {
    noStore(reply);
    d.sessions.signOut(token(req));
    clear(reply);
    return { address: null };
  });

  const signedIn = (req: FastifyRequest, reply: FastifyReply): Hex | null => {
    noStore(reply);
    const a = d.sessions.addressOf(token(req));
    if (!a) void reply.code(401).send({ error: "signed_out" });
    return a;
  };

  app.get("/api/inbox", async (req, reply) => {
    const a = signedIn(req, reply);
    if (!a) return reply;
    const prefs = prefsOf(a);
    try {
      const { pass, briefings } = await briefingsFor(d.db, d.briefing, d.limits, a, prefs.kinds, nowS());
      return { address: a, pass, briefings, prefs, kinds: d.limits.kinds, lookbackDays: d.limits.lookback_days };
    } catch {
      return reply.code(503).send({ error: "unavailable" });
    }
  });

  app.put<{ Body: { lang?: unknown; kinds?: unknown } }>("/api/inbox/prefs", async (req, reply) => {
    const a = signedIn(req, reply);
    if (!a) return reply;
    const { lang, kinds } = req.body ?? {};
    const okKinds = Array.isArray(kinds) && kinds.every((k) => typeof k === "number" && d.limits.kinds.includes(k));
    if ((lang !== "en" && lang !== "ms") || !okKinds) return reply.code(400).send({ error: "invalid" });
    const prefs: Prefs = { lang, kinds: [...new Set(kinds as number[])].sort() };
    d.sessions.savePrefs(a, prefs);
    return { prefs };
  });

  app.delete("/api/inbox", async (req, reply) => {
    const a = signedIn(req, reply);
    if (!a) return reply;
    d.sessions.forget(a);
    clear(reply);
    return { deleted: true };
  });
}
