// Public notice routes (PRD 4.6.2): /n/<id>.json serves the exact hashed bytes; /feed.json (JSON Feed 1.1) and
// /feed.xml (RSS 2.0) list the latest notices. Text comes from config/i18n (notices.*), not from code.
// With web.feed_groups set, /feed.json and /api/feed/notices put multiplier notices first and fold routine notices into
// one entry per UTC day (feed-groups.ts); /feed.xml, /api/notices and /n/<id> keep the flat list so old links still work.
import type { FastifyInstance } from "fastify";
import type { Db } from "../engine/db.js";
import { hasNoticeTables, latestNotices, noticeById, type NoticeRow } from "../agent/store.js";
import { groupedFeed, type FeedEntry, type FeedGrouping } from "./feed-groups.js";
import { loadConfig } from "../config.js";

export interface NoticeText {
  feedTitle: string;
  feedDescription: string;
  /** Item title template with {symbol} and {kind}. */
  item: string;
  kinds: Record<string, string>;
  /** Day group title per folded kind, with {count} and {date}. */
  groups?: Record<string, string>;
  /** Per wallet feed title with {wallet} (short address) and description (wallet-feed.ts). */
  walletFeedTitle?: string;
  walletFeedDescription?: string;
  /** Label before the Base block number in RSS item descriptions (wallet-feed.ts). */
  block?: string;
}

export interface NoticeRouteDeps {
  db: Db;
  limit: number;
  publicUrl: string;
  explorer: string;
  text: NoticeText;
  /** limits.json web.feed_groups; absent = flat newest-first list everywhere. */
  grouping?: FeedGrouping | undefined;
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function noticeTitle(n: Pick<NoticeRow, "symbol" | "kind">, text: NoticeText): string {
  return text.item.replace("{symbol}", n.symbol).replace("{kind}", text.kinds[String(n.kind)] ?? String(n.kind));
}

let sepolia: { chainId: number; explorer: string; network: string } | undefined;
/** Base Sepolia (testnet) explorer for notices posted there (config/sepolia.json), read once. */
const sepoliaNet = () => (sepolia ??= loadConfig<{ chainId: number; explorer: string; network: string }>("sepolia"));

/** Network and explorer link of a posted notice: Base Sepolia notices link to its explorer, others to the mainnet one. */
export function noticeChain(n: Pick<NoticeRow, "txHash" | "chainId">, mainnetExplorer: string): { network: string | null; tx: string | null } {
  if (!n.txHash) return { network: null, tx: null };
  const s = sepoliaNet();
  return n.chainId === s.chainId ? { network: s.network, tx: `${s.explorer}/tx/${n.txHash}` } : { network: "base", tx: `${mainnetExplorer}/tx/${n.txHash}` };
}

/** Base block the notice was read at, from its stored document (`block`); null when the document has none. */
export function noticeBlock(n: Pick<NoticeRow, "body">): string | null {
  try {
    const b = (JSON.parse(n.body) as { block?: unknown }).block;
    return typeof b === "string" && /^\d+$/.test(b) ? b : null;
  } catch {
    return null;
  }
}

export function noticeView(n: NoticeRow, d: Pick<NoticeRouteDeps, "publicUrl" | "explorer">) {
  const chain = noticeChain(n, d.explorer);
  return {
    id: n.id,
    kind: n.kind,
    token: n.token,
    symbol: n.symbol,
    dataHash: n.dataHash,
    createdAt: n.createdAt,
    block: noticeBlock(n),
    status: n.status,
    document: `${d.publicUrl}/n/${n.id}.json`,
    tx: chain.tx,
    network: chain.network,
    onchainId: n.onchainId,
  };
}

const dayLabel = (day: string) => new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

export function groupTitle(e: Extract<FeedEntry, { type: "group" }>, text: NoticeText): string {
  const tpl = text.groups?.[String(e.kind)] ?? text.kinds[String(e.kind)] ?? String(e.kind);
  return tpl.replace("{count}", String(e.notices.length)).replace("{date}", dayLabel(e.day));
}

export function registerNoticeRoutes(app: FastifyInstance, d: NoticeRouteDeps): void {
  const latest = () => (hasNoticeTables(d.db) ? latestNotices(d.db, d.limit) : []);

  app.get<{ Params: { file: string } }>("/n/:file", async (req, reply) => {
    const m = /^(\d{1,12})\.json$/.exec(req.params.file);
    if (!m) return reply.callNotFound();
    const n = hasNoticeTables(d.db) ? noticeById(d.db, Number(m[1])) : null;
    if (!n) return reply.code(404).send({ error: "unknown_notice" });
    return reply.header("content-type", "application/json; charset=utf-8").header("x-data-hash", n.dataHash).send(n.body);
  });

  const entries = (): FeedEntry[] =>
    d.grouping ? groupedFeed(d.db, d.grouping, d.limit) : latest().map((notice) => ({ type: "notice", notice }));

  app.get("/api/feed/notices", async () =>
    entries().map((e) =>
      e.type === "notice"
        ? { type: "notice", ...noticeView(e.notice, d) }
        : { type: "group", kind: e.kind, day: e.day, count: e.notices.length, notices: e.notices.map((n) => noticeView(n, d)) },
    ),
  );

  app.get("/api/notices", async () => latest().map((n) => ({ ...noticeView(n, d), title: noticeTitle(n, d.text) })));

  app.get<{ Params: { id: string } }>("/api/notices/:id", async (req, reply) => {
    const n = /^\d{1,12}$/.test(req.params.id) && hasNoticeTables(d.db) ? noticeById(d.db, Number(req.params.id)) : null;
    if (!n) return reply.code(404).send({ error: "unknown_notice" });
    return { ...noticeView(n, d), doc: JSON.parse(n.body) as Record<string, string | null> };
  });

  app.get("/feed.json", async (_req, reply) => {
    const items = entries().map((e) => {
      if (e.type === "notice") {
        const n = e.notice;
        return { id: String(n.id), url: `${d.publicUrl}/n/${n.id}.json`, title: noticeTitle(n, d.text), content_text: noticeTitle(n, d.text), date_published: n.createdAt, _pegang: noticeView(n, d) };
      }
      const anchor = `day-${e.kind}-${e.day}`;
      return {
        id: anchor,
        url: `${d.publicUrl}/feed#${anchor}`,
        title: groupTitle(e, d.text),
        content_text: e.notices.map((n) => n.symbol).join(", "),
        date_published: e.notices[0]!.createdAt,
        _pegang: { group: { kind: e.kind, day: e.day, count: e.notices.length, notices: e.notices.map((n) => noticeView(n, d)) } },
      };
    });
    return reply.header("content-type", "application/feed+json; charset=utf-8").send({
      version: "https://jsonfeed.org/version/1.1",
      title: d.text.feedTitle,
      description: d.text.feedDescription,
      home_page_url: `${d.publicUrl}/feed`,
      feed_url: `${d.publicUrl}/feed.json`,
      items,
    });
  });

  app.get("/feed.xml", async (_req, reply) => {
    const items = latest()
      .map((n) => {
        const url = `${d.publicUrl}/n/${n.id}.json`;
        return `<item><title>${xml(noticeTitle(n, d.text))}</title><link>${xml(url)}</link><guid isPermaLink="true">${xml(url)}</guid><pubDate>${new Date(n.createdAt).toUTCString()}</pubDate><description>${xml(`dataHash ${n.dataHash}`)}</description></item>`;
      })
      .join("");
    const body = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${xml(d.text.feedTitle)}</title><link>${xml(`${d.publicUrl}/feed`)}</link><description>${xml(d.text.feedDescription)}</description>${items}</channel></rss>`;
    return reply.header("content-type", "application/rss+xml; charset=utf-8").send(body);
  });
}
