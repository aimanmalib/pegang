// Open Graph and Twitter tags injected into index.html (PRD 4.12, ADR 0023): crawlers do not run the web app.
// /p/<address> gets its holder card, /t/<symbol> its title; every other HTML page gets the site preview (title, line, site card).
// Titles come from the language files; image URLs are absolute (limits.json web.public_url + web.og.image_path).
// The same line also goes out as the plain meta description, which search engines and link checkers read (ADR 0053).
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export interface OgText {
  passTitle: string;
  tokenTitle: string;
  description: string;
  siteName: string;
  siteTitle: string;
  siteImageAlt: string;
}

/** The site card (limits.json web.og): path under the public URL and its size in px. */
export interface SiteImage {
  image_path: string;
  width: number;
  height: number;
}

/** Page paths echoed into og:url; anything else (odd characters, very long) falls back to the site root. */
const SAFE_PATH = /^(\/[A-Za-z0-9._-]{1,64}){0,4}\/?$/;

export function ogTags(path: string, publicUrl: string, text: OgText, site: SiteImage): string {
  const pathname = path.split("?")[0] ?? "/";
  const [, head, arg = ""] = pathname.split("/");
  let a: string;
  try {
    a = decodeURIComponent(arg);
  } catch {
    a = "";
  }
  const siteCard: Record<string, string> = {
    "og:image": `${publicUrl}${site.image_path}`,
    "og:image:width": String(site.width),
    "og:image:height": String(site.height),
    "og:image:alt": text.siteImageAlt,
  };
  let tags: Record<string, string>;
  if (head === "p" && /^0x[0-9a-fA-F]{40}$/.test(a)) {
    tags = { "og:title": text.passTitle, "og:image": `${publicUrl}/card/p/${a.toLowerCase()}.png`, "og:url": `${publicUrl}/p/${a}` };
  } else if (head === "t" && /^[A-Za-z0-9.]{1,16}$/.test(a)) {
    tags = { "og:title": text.tokenTitle.replace("{symbol}", a), ...siteCard, "og:url": `${publicUrl}/t/${a}` };
  } else {
    tags = { "og:title": text.siteTitle, ...siteCard, "og:url": `${publicUrl}${SAFE_PATH.test(pathname) ? pathname : "/"}` };
  }
  Object.assign(tags, { description: text.description, "og:description": text.description, "og:site_name": text.siteName, "og:type": "website", "twitter:card": "summary_large_image" });
  return Object.entries(tags)
    .map(([k, v]) => `<meta ${k.startsWith("og:") ? "property" : "name"}="${k}" content="${esc(v)}">`)
    .join("");
}

export function withOg(html: string, tags: string | null): string {
  return tags ? html.replace("</head>", `${tags}</head>`) : html;
}
