// Per wallet feeds (J2l): /w/<address>/feed.json (JSON Feed 1.1) and /w/<address>/feed.xml (RSS 2.0) list the agent's
// notices for the tokens the wallet holds on Base (the same position read as /api/w, with its per IP limit) and the
// tokens it follows on Base Sepolia (the indexed Followed/Unfollowed logs). Computed on each request; the address is not
// stored or logged here, and the usage counter does not match these paths. Kinds, item count and max-age come from
// limits.json web.wallet_feed; titles from config/i18n (notices.*).
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { getAddress, isAddress } from "viem";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import type { LookupResult } from "../wallet/lookup.js";
import { hasNoticeTables, noticesForTokens, type NoticeRow } from "../agent/store.js";
import { noticeTitle, noticeView, type NoticeText } from "./notices.js";

export interface WalletFeedLimits {
  kinds: number[];
  limit: number;
  cache_s: number;
}

export interface WalletFeedDeps {
  db: Db;
  publicUrl: string;
  explorer: string;
  text: NoticeText;
  limits: WalletFeedLimits;
  /** Tokens the wallet holds now (Base); same limiter and answers as the wallet page lookup. */
  held: (ip: string, wallet: Hex) => Promise<LookupResult<{ tokens: { token: string }[] }>>;
  /** Tokens the wallet follows on Base Sepolia; absent when no Sepolia contracts are configured. */
  followed?: ((wallet: string) => string[]) | undefined;
  ip: (req: FastifyRequest) => string;
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

type Built = { ok: true; wallet: Hex; notices: NoticeRow[] } | { ok: false };

/** Notices for one wallet, or a reply already sent (400, 429, 503). */
export async function walletNotices(d: WalletFeedDeps, req: FastifyRequest<{ Params: { address: string } }>, reply: FastifyReply): Promise<Built> {
  reply.header("x-robots-tag", "noindex");
  const address = req.params.address;
  if (!isAddress(address, { strict: false })) {
    await reply.code(400).send({ error: "invalid_address" });
    return { ok: false };
  }
  const wallet = getAddress(address);
  let result: Awaited<ReturnType<WalletFeedDeps["held"]>>;
  try {
    result = await d.held(d.ip(req), wallet);
  } catch {
    result = { status: "unavailable", retryAfterS: 30 };
  }
  if (result.status !== "ok") {
    const code = result.status === "limited" ? 429 : 503;
    await reply.code(code).header("retry-after", String(result.retryAfterS)).header("cache-control", "no-store").send({ error: result.status, retryAfterS: result.retryAfterS });
    return { ok: false };
  }
  const tokens = [...result.value.tokens.map((t) => t.token), ...(d.followed?.(wallet) ?? [])];
  const kinds = new Set(d.limits.kinds);
  // Read a wider window than `limit` so filtering by kind still fills the feed.
  const rows = hasNoticeTables(d.db) ? noticesForTokens(d.db, tokens, d.limits.limit * 4) : [];
  return { ok: true, wallet, notices: rows.filter((n) => kinds.has(n.kind)).slice(0, d.limits.limit) };
}

export function registerWalletFeed(app: FastifyInstance, d: WalletFeedDeps): void {
  const title = (w: Hex) => (d.text.walletFeedTitle ?? d.text.feedTitle).replace("{wallet}", short(w));
  const cache = (reply: FastifyReply) => reply.header("cache-control", `public, max-age=${d.limits.cache_s}`);

  app.get<{ Params: { address: string } }>("/w/:address/feed.json", async (req, reply) => {
    const b = await walletNotices(d, req, reply);
    if (!b.ok) return reply;
    const page = `${d.publicUrl}/w/${b.wallet}`;
    return cache(reply)
      .header("content-type", "application/feed+json; charset=utf-8")
      .send({
        version: "https://jsonfeed.org/version/1.1",
        title: title(b.wallet),
        description: d.text.walletFeedDescription ?? d.text.feedDescription,
        home_page_url: page,
        feed_url: `${page}/feed.json`,
        items: b.notices.map((n) => ({
          id: String(n.id),
          url: `${d.publicUrl}/n/${n.id}.json`,
          title: noticeTitle(n, d.text),
          content_text: noticeTitle(n, d.text),
          date_published: n.createdAt,
          _pegang: noticeView(n, d),
        })),
      });
  });

  app.get<{ Params: { address: string } }>("/w/:address/feed.xml", async (req, reply) => {
    const b = await walletNotices(d, req, reply);
    if (!b.ok) return reply;
    const page = `${d.publicUrl}/w/${b.wallet}`;
    const items = b.notices
      .map((n) => {
        const url = `${d.publicUrl}/n/${n.id}.json`;
        const { tx, block } = noticeView(n, d);
        const at = block && d.text.block ? `${d.text.block} ${block} · ` : "";
        const desc = `${at}dataHash ${n.dataHash}${tx ? ` · ${tx}` : ""}`;
        return `<item><title>${xml(noticeTitle(n, d.text))}</title><link>${xml(url)}</link><guid isPermaLink="true">${xml(url)}</guid><pubDate>${new Date(n.createdAt).toUTCString()}</pubDate><description>${xml(desc)}</description></item>`;
      })
      .join("");
    const body = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${xml(title(b.wallet))}</title><link>${xml(page)}</link><description>${xml(d.text.walletFeedDescription ?? d.text.feedDescription)}</description>${items}</channel></rss>`;
    return cache(reply).header("content-type", "application/rss+xml; charset=utf-8").send(body);
  });
}
