// Share card (PRD 4.9): 1200 x 675 PNG rendered on the server with satori (layout to SVG) and resvg (SVG to PNG); no browser.
// Content: the Pegang name, "Holder Pass #n", the shortened address, symbol chips (at most card_symbols_max, then "+n"),
// pass date, dividend events held, the onchain line with block number and a one-line disclaimer. No company logos, no amounts.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import type { PassView } from "./view.js";

const require = createRequire(import.meta.url);
const font = (pkg: string, file: string) => readFileSync(require.resolve(`@fontsource/${pkg}/files/${file}`));
let fonts: { name: string; data: Buffer; weight: 400 | 500 | 600; style: "normal" }[] | null = null;
const loadFonts = () =>
  (fonts ??= [
    { name: "Serif", data: font("source-serif-4", "source-serif-4-latin-400-normal.woff"), weight: 400, style: "normal" },
    { name: "Serif", data: font("source-serif-4", "source-serif-4-latin-600-normal.woff"), weight: 600, style: "normal" },
    { name: "Mono", data: font("ibm-plex-mono", "ibm-plex-mono-latin-400-normal.woff"), weight: 400, style: "normal" },
    { name: "Mono", data: font("ibm-plex-mono", "ibm-plex-mono-latin-500-normal.woff"), weight: 500, style: "normal" },
  ]);

/** Card colours mirror apps/web/src/styles/tokens.css (paper, ink, muted ink, accent, rule). */
export interface CardPalette {
  paper: string;
  ink: string;
  muted: string;
  accent: string;
  rule: string;
}

export interface CardText {
  brand: string;
  pass: string;
  since: string;
  dividends: string;
  onchain: string;
  disclaimer: string;
  more: string;
}

type Node = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, ...children: (Node | string)[]): Node => ({
  type,
  props: { style: { display: "flex", ...style }, children: children.length === 1 ? children[0] : children },
});
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m));
export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Guilloche band as an SVG data URI: static interleaved sine curves, the same motif as the web header. */
function guilloche(color: string, width: number): string {
  const paths: string[] = [];
  for (let k = 0; k < 6; k++) {
    let d = "";
    for (let x = 0; x <= width; x += 8) {
      const y = 40 + 26 * Math.sin((x / width) * Math.PI * 6 + k * 0.55) * Math.cos((x / width) * Math.PI * 2 + k * 0.3);
      d += `${x === 0 ? "M" : "L"}${x} ${y.toFixed(1)} `;
    }
    paths.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="1.1" opacity="0.55"/>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="80" viewBox="0 0 ${width} 80">${paths.join("")}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

export function cardTree(v: PassView, text: CardText, pal: CardPalette, size: { width: number; height: number }, maxSymbols: number, dateText: string): Node {
  const shown = v.clubs.slice(0, maxSymbols);
  const extra = v.clubs.length - shown.length;
  const chip = (label: string) =>
    h("div", { border: `2px solid ${pal.accent}`, color: pal.accent, borderRadius: 999, padding: "6px 18px", fontFamily: "Mono", fontSize: 26, fontWeight: 500, marginRight: 12, marginBottom: 12 }, label);
  return h(
    "div",
    { width: size.width, height: size.height, boxSizing: "border-box", background: pal.paper, color: pal.ink, flexDirection: "column", padding: "48px 64px", fontFamily: "Serif", border: `14px solid ${pal.accent}` },
    h("div", { justifyContent: "space-between", alignItems: "baseline" },
      h("div", { fontSize: 40, fontWeight: 600, letterSpacing: 1 }, text.brand),
      h("div", { fontFamily: "Mono", fontSize: 24, color: pal.muted }, shortAddress(v.address)),
    ),
    { type: "img", props: { src: guilloche(pal.rule, size.width - 156), width: size.width - 156, height: 80, style: { marginTop: 12 } } },
    h("div", { fontSize: 76, fontWeight: 600, marginTop: 8 }, fill(text.pass, { n: v.id })),
    h("div", { flexWrap: "wrap", marginTop: 24 }, ...shown.map((c) => chip(c.symbol)), ...(extra > 0 ? [chip(fill(text.more, { n: extra }))] : [])),
    h("div", { marginTop: "auto", flexDirection: "column", fontSize: 26 },
      h("div", { justifyContent: "space-between" },
        h("div", {}, fill(text.since, { date: dateText })),
        h("div", {}, fill(text.dividends, { n: v.dividendEvents })),
      ),
      h("div", { fontFamily: "Mono", fontSize: 22, color: pal.accent, marginTop: 14 }, fill(text.onchain, { block: v.block })),
      h("div", { fontSize: 18, color: pal.muted, marginTop: 10 }, text.disclaimer),
    ),
  );
}

export async function renderCard(v: PassView, text: CardText, pal: CardPalette, size: { width: number; height: number }, maxSymbols: number, dateText: string): Promise<Buffer> {
  const svg = await satori(cardTree(v, text, pal, size, maxSymbols, dateText) as never, { width: size.width, height: size.height, fonts: loadFonts() });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: size.width } }).render().asPng());
}
