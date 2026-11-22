// Site link preview card (ADR 0023): the og:image for every HTML page without its own card. Same renderer, fonts, palette and
// guilloche as the Holder Pass card (pass/card.ts); text from the language files, size and path from limits.json web.og.
// Content: the Pegang name, the site host, the guilloche band, the home title, the og description and the fixed disclaimer.
import type { FastifyInstance } from "fastify";
import { loadConfig, loadMessages, type Lang } from "../config.js";
import { guilloche, h, toPng, type CardPalette, type Node } from "../pass/card.js";

export interface SiteCardText {
  brand: string;
  title: string;
  description: string;
  disclaimer: string;
}

export interface SiteCardLimits {
  image_path: string;
  width: number;
  height: number;
  max_kb: number;
  cache_s: number;
}

export interface SiteCardDeps {
  limits: SiteCardLimits;
  palette: CardPalette;
  /** Shown in the top corner: the site host from limits.json web.public_url. */
  host: string;
  text: Record<Lang, SiteCardText>;
}

/** Card text from config/i18n: the brand and disclaimer of the pass card, the site title and description of the og block. */
export function siteCardText(lang: Lang): SiteCardText {
  const m = loadMessages(lang) as { card: { brand: string; disclaimer: string }; og: { siteTitle: string; description: string } };
  return { brand: m.card.brand, title: m.og.siteTitle, description: m.og.description, disclaimer: m.card.disclaimer };
}

/** Everything the route needs, from limits.json (web.og, pass.card_palette) and both language files. */
export function siteCardDeps(publicUrl: string): SiteCardDeps {
  const l = loadConfig<{ web: { og: SiteCardLimits }; pass: { card_palette: CardPalette } }>("limits");
  const host = publicUrl ? new URL(publicUrl).host : "";
  return { limits: l.web.og, palette: l.pass.card_palette, host, text: { en: siteCardText("en"), ms: siteCardText("ms") } };
}

export function siteTree(text: SiteCardText, host: string, pal: CardPalette, size: { width: number; height: number }): Node {
  return h(
    "div",
    { width: size.width, height: size.height, boxSizing: "border-box", background: pal.paper, color: pal.ink, flexDirection: "column", padding: "48px 64px", fontFamily: "Serif", border: `14px solid ${pal.accent}` },
    h("div", { justifyContent: "space-between", alignItems: "baseline" },
      h("div", { fontSize: 40, fontWeight: 600, letterSpacing: 1 }, text.brand),
      h("div", { fontFamily: "Mono", fontSize: 24, color: pal.muted }, host),
    ),
    { type: "img", props: { src: guilloche(pal.rule, size.width - 156), width: size.width - 156, height: 80, style: { marginTop: 12 } } },
    h("div", { fontSize: 64, fontWeight: 600, lineHeight: 1.12, marginTop: 8 }, text.title),
    h("div", { fontSize: 30, lineHeight: 1.35, color: pal.muted, marginTop: 22 }, text.description),
    h("div", { marginTop: "auto", fontSize: 18, color: pal.muted }, text.disclaimer),
  );
}

export const renderSiteCard = (text: SiteCardText, host: string, pal: CardPalette, size: { width: number; height: number }): Promise<Buffer> =>
  toPng(siteTree(text, host, pal, size), size);

/** GET <image_path>[?lang=ms]: rendered once per language, then served from memory (the card only changes with config). */
export function registerSiteCard(app: FastifyInstance, d: SiteCardDeps): void {
  const size = { width: d.limits.width, height: d.limits.height };
  const cards = new Map<Lang, Promise<Buffer>>();
  const card = (lang: Lang) => {
    let p = cards.get(lang);
    if (!p) {
      p = renderSiteCard(d.text[lang], d.host, d.palette, size);
      p.catch(() => cards.delete(lang));
      cards.set(lang, p);
    }
    return p;
  };
  app.get<{ Querystring: { lang?: string } }>(d.limits.image_path, async (req, reply) => {
    const png = await card(req.query.lang === "ms" ? "ms" : "en");
    return reply.header("content-type", "image/png").header("cache-control", `public, max-age=${d.limits.cache_s}`).send(png);
  });
}
