// Base App / Farcaster mini app (J2g, ADR 0057): the domain manifest at /.well-known/farcaster.json and the fc:miniapp embed tag
// on the home, token and wallet pages. Everything here runs only while flags.json miniapp is on; with it off the server registers
// nothing and pages carry no embed tag. Paths, sizes and category come from config/miniapp.json, text from config/i18n (miniapp),
// the splash colour from limits.json pass.card_palette.paper. There is no accountAssociation: the project has no Farcaster account,
// so the app opens from its URL or an embed and is not found through search in the Base App.
import type { FastifyInstance } from "fastify";
import { loadConfig, loadMessages } from "../config.js";
import type { CspDirectives } from "./csp.js";

export interface MiniappConfig {
  manifest_path: string;
  home_path: string;
  icon_path: string;
  splash_path: string;
  webhook_path: string | null;
  primary_category: string;
  tags: string[];
  sizes: { icon: number; splash: number };
  cache_s: number;
  embed: { image_path: string; width: number; height: number; paths: string[] };
  frame_ancestors: string[];
  /** Notification events and their checks (J2m, miniapp/setup.ts); absent in older configs. */
  notify?: { key_registry: { chain_id: number; rpc: string; address: string }; quick_auth: { origin: string }; notification_hosts: string[] };
}

export interface MiniappText {
  name: string;
  subtitle: string;
  tagline: string;
  description: string;
  ogTitle: string;
  ogDescription: string;
  buttonTitle: string;
}

export interface MiniappDeps {
  config: MiniappConfig;
  text: MiniappText;
  publicUrl: string;
  /** Splash background (limits.json pass.card_palette.paper). */
  splashColor: string;
  /** The 1200x630 site card (limits.json web.og.image_path), used as hero and og image. */
  siteImagePath: string;
}

/** Config, English text and colours from the config files. The manifest is one language; English is what hosts show.
 * `notify` (flags.json miniapp_notify) keeps webhook_path; off, the manifest carries no webhookUrl. */
export function miniappDeps(publicUrl: string, notify = false): MiniappDeps {
  const limits = loadConfig<{ web: { og: { image_path: string } }; pass: { card_palette: { paper: string } } }>("limits");
  const text = (loadMessages("en") as { miniapp: MiniappText }).miniapp;
  const config = loadConfig<MiniappConfig>("miniapp");
  return { config: notify ? config : { ...config, webhook_path: null }, text, publicUrl, splashColor: limits.pass.card_palette.paper, siteImagePath: limits.web.og.image_path };
}

/** The `miniapp` object of the domain manifest (miniapps.farcaster.xyz specification, version 1). */
export function miniappManifest(d: MiniappDeps): Record<string, unknown> {
  const u = (p: string) => `${d.publicUrl}${p}`;
  const c = d.config;
  const m: Record<string, unknown> = {
    version: "1",
    name: d.text.name,
    iconUrl: u(c.icon_path),
    homeUrl: u(c.home_path),
    imageUrl: u(c.embed.image_path),
    buttonTitle: d.text.buttonTitle,
    splashImageUrl: u(c.splash_path),
    splashBackgroundColor: d.splashColor,
    subtitle: d.text.subtitle,
    description: d.text.description,
    primaryCategory: c.primary_category,
    tags: c.tags,
    heroImageUrl: u(d.siteImagePath),
    tagline: d.text.tagline,
    ogTitle: d.text.ogTitle,
    ogDescription: d.text.ogDescription,
    ogImageUrl: u(d.siteImagePath),
    canonicalDomain: new URL(d.publicUrl).hostname,
  };
  if (c.webhook_path) m.webhookUrl = u(c.webhook_path);
  return m;
}

/** Page paths echoed into the launch URL; anything else opens the home page (same rule as og:url). */
const SAFE_PATH = /^(\/[A-Za-z0-9._-]{1,64}){0,4}\/?$/;

/** True when the page gets an embed: "/" matches the home page only, "/t/" every path under /t/. */
export function embedPage(pathname: string, paths: string[]): boolean {
  return paths.some((p) => (p === "/" ? pathname === "/" : pathname.startsWith(p) && pathname.length > p.length));
}

/** The embed JSON for one page: the 3:2 site card and one button that launches the app on that page. */
export function miniappEmbed(d: MiniappDeps, pathname: string, type: "launch_miniapp" | "launch_frame" = "launch_miniapp"): Record<string, unknown> {
  const url = `${d.publicUrl}${SAFE_PATH.test(pathname) ? pathname : d.config.home_path}`;
  return {
    version: "1",
    imageUrl: `${d.publicUrl}${d.config.embed.image_path}`,
    button: {
      title: d.text.buttonTitle,
      action: { type, name: d.text.name, url, splashImageUrl: `${d.publicUrl}${d.config.splash_path}`, splashBackgroundColor: d.splashColor },
    },
  };
}

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** <meta> tags for one page: fc:miniapp, plus fc:frame (launch_frame) for clients that still read the older name. Empty when not listed. */
export function miniappTags(d: MiniappDeps, url: string): string {
  const pathname = url.split("?")[0] ?? "/";
  if (!embedPage(pathname, d.config.embed.paths)) return "";
  return (
    `<meta name="fc:miniapp" content="${attr(JSON.stringify(miniappEmbed(d, pathname)))}">` +
    `<meta name="fc:frame" content="${attr(JSON.stringify(miniappEmbed(d, pathname, "launch_frame")))}">`
  );
}

/** GET /.well-known/farcaster.json. */
export function registerMiniapp(app: FastifyInstance, d: MiniappDeps): void {
  const body = JSON.stringify({ miniapp: miniappManifest(d) });
  app.get(d.config.manifest_path, async (_req, reply) =>
    reply.header("content-type", "application/json; charset=utf-8").header("cache-control", `public, max-age=${d.config.cache_s}`).header("access-control-allow-origin", "*").send(body),
  );
}

/** CSP directives with frame-ancestors opened to the configured mini app web clients (only called while the flag is on). */
export function withMiniappFrames(directives: CspDirectives, ancestors: string[], connect: string[] = []): CspDirectives {
  const out: CspDirectives = { ...directives, "frame-ancestors": ["'self'", ...ancestors] };
  // Quick Auth (J2m): the mini app SDK fetches its token from the issuer, so connect-src opens to it while notifications are on.
  if (connect.length > 0) out["connect-src"] = [...(directives["connect-src"] ?? ["'self'"]), ...connect];
  return out;
}
