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
  preview: { corner: string; title: string; since: string; dividends: string; mark: string };
}

export type Node = { type: string; props: Record<string, unknown> };
export const h = (type: string, style: Record<string, unknown>, ...children: (Node | string)[]): Node => ({
  type,
  props: { style: { display: "flex", ...style }, children: children.length === 1 ? children[0] : children },
});
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m));
export const shortAddress = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** Guilloche band as an SVG data URI: static interleaved sine curves, the same motif as the web header. */
export function guilloche(color: string, width: number): string {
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

/** What one card shows. The real card and the preview card share this layout; only the preview has no proof line. */
interface CardContent {
  corner: string;
  title: string;
  chips: string[];
  left: string;
  right: string;
  /** Onchain proof line (real cards) or the preview notice; proof lines use the accent, the notice uses muted ink. */
  mark: { text: string; proof: boolean };
  frame: "accent" | "rule";
}

function layout(c: CardContent, text: CardText, pal: CardPalette, size: { width: number; height: number }, maxSymbols: number): Node {
  const shown = c.chips.slice(0, maxSymbols);
  const extra = c.chips.length - shown.length;
  const chip = (label: string) =>
    h("div", { border: `2px solid ${pal.accent}`, color: pal.accent, borderRadius: 999, padding: "6px 18px", fontFamily: "Mono", fontSize: 26, fontWeight: 500, marginRight: 12, marginBottom: 12 }, label);
  return h(
    "div",
    { width: size.width, height: size.height, boxSizing: "border-box", background: pal.paper, color: pal.ink, flexDirection: "column", padding: "48px 64px", fontFamily: "Serif", border: `14px solid ${pal[c.frame]}` },
    h("div", { justifyContent: "space-between", alignItems: "baseline" },
      h("div", { fontSize: 40, fontWeight: 600, letterSpacing: 1 }, text.brand),
      h("div", { fontFamily: "Mono", fontSize: 24, color: pal.muted }, c.corner),
    ),
    { type: "img", props: { src: guilloche(pal.rule, size.width - 156), width: size.width - 156, height: 80, style: { marginTop: 12 } } },
    h("div", { fontSize: 76, fontWeight: 600, marginTop: 8 }, c.title),
    h("div", { flexWrap: "wrap", marginTop: 24 }, ...shown.map(chip), ...(extra > 0 ? [chip(fill(text.more, { n: extra }))] : [])),
    h("div", { marginTop: "auto", flexDirection: "column", fontSize: 26 },
      h("div", { justifyContent: "space-between", gap: 32 }, h("div", {}, c.left), h("div", {}, c.right)),
      h("div", { fontFamily: "Mono", fontSize: 22, color: c.mark.proof ? pal.accent : pal.muted, marginTop: 14 }, c.mark.text),
      h("div", { fontSize: 18, color: pal.muted, marginTop: 10 }, text.disclaimer),
    ),
  );
}

export function cardTree(v: PassView, text: CardText, pal: CardPalette, size: { width: number; height: number }, maxSymbols: number, dateText: string): Node {
  return layout(
    {
      corner: shortAddress(v.address),
      title: fill(text.pass, { n: v.id }),
      chips: v.clubs.map((c) => c.symbol),
      left: fill(text.since, { date: dateText }),
      right: fill(text.dividends, { n: v.dividendEvents }),
      mark: { text: fill(text.onchain, { block: v.block }), proof: true },
      frame: "accent",
    },
    text, pal, size, maxSymbols,
  );
}

/**
 * Preview card for the no-chain mode (PRD 3.3): the same layout with example symbols from config, no address, no pass number,
 * no block number and no proof line, so it cannot be mistaken for an issued pass.
 */
export function previewTree(text: CardText, symbols: string[], pal: CardPalette, size: { width: number; height: number }, maxSymbols: number): Node {
  const p = text.preview;
  return layout(
    { corner: p.corner, title: p.title, chips: symbols, left: p.since, right: p.dividends, mark: { text: p.mark, proof: false }, frame: "rule" },
    text, pal, size, maxSymbols,
  );
}

export const toPng = async (tree: Node, size: { width: number; height: number }): Promise<Buffer> => {
  const svg = await satori(tree as never, { width: size.width, height: size.height, fonts: loadFonts() });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: size.width } }).render().asPng());
};

export async function renderPreview(text: CardText, symbols: string[], pal: CardPalette, size: { width: number; height: number }, maxSymbols: number): Promise<Buffer> {
  return toPng(previewTree(text, symbols, pal, size, maxSymbols), size);
}

export async function renderCard(v: PassView, text: CardText, pal: CardPalette, size: { width: number; height: number }, maxSymbols: number, dateText: string): Promise<Buffer> {
  return toPng(cardTree(v, text, pal, size, maxSymbols, dateText), size);
}
