// Public notice routes (PRD 4.6.2): /n/<id>.json serves the exact hashed bytes; /feed.json (JSON Feed 1.1) and
// /feed.xml (RSS 2.0) list the latest notices. Text comes from config/i18n (notices.*), not from code.
import type { FastifyInstance } from "fastify";
import type { Db } from "../engine/db.js";
import { hasNoticeTables, latestNotices, noticeById, type NoticeRow } from "../agent/store.js";

export interface NoticeText {
  feedTitle: string;
  feedDescription: string;
  /** Item title template with {symbol} and {kind}. */
  item: string;
  kinds: Record<string, string>;
}

export interface NoticeRouteDeps {
  db: Db;
  limit: number;
  publicUrl: string;
  explorer: string;
  text: NoticeText;
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function noticeTitle(n: Pick<NoticeRow, "symbol" | "kind">, text: NoticeText): string {
  return text.item.replace("{symbol}", n.symbol).replace("{kind}", text.kinds[String(n.kind)] ?? String(n.kind));
}

export function noticeView(n: NoticeRow, d: Pick<NoticeRouteDeps, "publicUrl" | "explorer">) {
  return {
    id: n.id,
    kind: n.kind,
    token: n.token,
    symbol: n.symbol,
    dataHash: n.dataHash,
    createdAt: n.createdAt,
    status: n.status,
    document: `${d.publicUrl}/n/${n.id}.json`,
    tx: n.txHash ? `${d.explorer}/tx/${n.txHash}` : null,
    onchainId: n.onchainId,
  };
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

  app.get("/api/notices", async () => latest().map((n) => ({ ...noticeView(n, d), title: noticeTitle(n, d.text) })));

  app.get<{ Params: { id: string } }>("/api/notices/:id", async (req, reply) => {
    const n = /^\d{1,12}$/.test(req.params.id) && hasNoticeTables(d.db) ? noticeById(d.db, Number(req.params.id)) : null;
    if (!n) return reply.code(404).send({ error: "unknown_notice" });
    return { ...noticeView(n, d), doc: JSON.parse(n.body) as Record<string, string | null> };
  });

  app.get("/feed.json", async (_req, reply) => {
    const items = latest().map((n) => ({
      id: String(n.id),
      url: `${d.publicUrl}/n/${n.id}.json`,
      title: noticeTitle(n, d.text),
      content_text: noticeTitle(n, d.text),
      date_published: n.createdAt,
      _pegang: noticeView(n, d),
    }));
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
