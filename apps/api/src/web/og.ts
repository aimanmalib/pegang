// Open Graph tags injected into index.html for /p/<address> and /t/<symbol> (PRD 4.12): crawlers do not run the web app.
// Titles come from the language files; the card image URL is absolute (limits.json web.public_url).
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export interface OgText {
  passTitle: string;
  tokenTitle: string;
  description: string;
}

export function ogTags(path: string, publicUrl: string, text: OgText): string | null {
  const [, head, arg = ""] = path.split("?")[0]?.split("/") ?? [];
  const a = decodeURIComponent(arg);
  const tags: Record<string, string> = {};
  if (head === "p" && /^0x[0-9a-fA-F]{40}$/.test(a)) {
    tags["og:title"] = text.passTitle;
    tags["og:image"] = `${publicUrl}/card/p/${a.toLowerCase()}.png`;
    tags["twitter:card"] = "summary_large_image";
  } else if (head === "t" && /^[A-Za-z0-9.]{1,16}$/.test(a)) {
    tags["og:title"] = text.tokenTitle.replace("{symbol}", a);
  } else return null;
  tags["og:description"] = text.description;
  tags["og:url"] = `${publicUrl}/${head}/${a}`;
  return Object.entries(tags)
    .map(([k, v]) => `<meta ${k.startsWith("twitter:") ? "name" : "property"}="${k}" content="${esc(v)}">`)
    .join("");
}

export function withOg(html: string, tags: string | null): string {
  return tags ? html.replace("</head>", `${tags}</head>`) : html;
}
