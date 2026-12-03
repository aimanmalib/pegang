// /sitemap.xml and /robots.txt (H9). The sitemap lists the fixed pages from limits.json web.sitemap.pages, then every
// monitored token (/t/<symbol>), weekly report (/weekly/<date>) and notice (/n/<id>, newest first), capped at max_urls.
// Wallet pages (/w/*) are never listed: they carry noindex (PRD 4.5). robots.txt allows all and points at the sitemap.
import type { FastifyInstance } from "fastify";
import { hasNoticeTables } from "../agent/store.js";
import type { Db } from "../engine/db.js";
import { weeklyList } from "../weekly/store.js";
import { tokenList } from "./read.js";

export interface SitemapConfig {
  /** Fixed site paths, each starting with "/". */
  pages: string[];
  /** Upper bound on <url> entries (the sitemap protocol allows 50,000). */
  max_urls: number;
  /** Cache-Control for both documents. */
  cache_control: string;
}

export interface SitemapDeps extends SitemapConfig {
  db: Db;
  publicUrl: string;
}

const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** Site paths in sitemap order, without the origin; never a /w/ path. */
export function sitemapPaths(d: Omit<SitemapDeps, "publicUrl" | "cache_control">): string[] {
  const notices = hasNoticeTables(d.db)
    ? (d.db.prepare("SELECT id FROM notices ORDER BY id DESC LIMIT ?").all(d.max_urls) as { id: number }[]).map((r) => `/n/${r.id}`)
    : [];
  const paths = [
    ...d.pages,
    ...tokenList(d.db).map((t) => `/t/${encodeURIComponent(t.symbol)}`),
    ...weeklyList(d.db, d.max_urls).map((w) => `/weekly/${w.date}`),
    ...notices,
  ];
  return [...new Set(paths)].filter((p) => !p.startsWith("/w/")).slice(0, d.max_urls);
}

export function sitemapXml(origin: string, paths: string[]): string {
  const urls = paths.map((p) => `  <url><loc>${escapeXml(origin + p)}</loc></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export const robotsTxt = (origin: string) => `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`;

export function registerSitemapRoutes(app: FastifyInstance, d: SitemapDeps): void {
  const origin = new URL(d.publicUrl).origin;
  app.get("/sitemap.xml", async (_req, reply) =>
    reply.header("content-type", "application/xml; charset=utf-8").header("cache-control", d.cache_control).send(sitemapXml(origin, sitemapPaths(d))),
  );
  app.get("/robots.txt", async (_req, reply) =>
    reply.header("content-type", "text/plain; charset=utf-8").header("cache-control", d.cache_control).send(robotsTxt(origin)),
  );
}
