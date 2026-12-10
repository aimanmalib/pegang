// Writes the site icons (ADR 0023): apps/web/public/icon.svg (the Pegang seal: a double ring in the accent green, a guilloche
// rosette in the rule colour and a serif "P" turned into a path, so no font is needed), favicon.ico (one PNG inside an ICO
// container) and apple-touch-icon.png. Colours come from limits.json pass.card_palette, sizes from web.og.icon_sizes.
// Run after changing the palette or the mark: node scripts/og/icons.mjs (the outputs are committed; a test checks them).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(join(root, "apps/api/package.json"));
const satori = require("satori").default;
const { Resvg } = require("@resvg/resvg-js");
const limits = JSON.parse(readFileSync(join(root, "config/limits.json"), "utf8"));
const pal = limits.pass.card_palette;
const sizes = limits.web.og.icon_sizes;
const out = join(root, "apps/web/public");

// The "P" glyph from Source Serif 4 semibold (the wordmark face), laid out by satori, which writes text as paths.
const font = readFileSync(require.resolve("@fontsource/source-serif-4/files/source-serif-4-latin-600-normal.woff"));
const glyphSvg = await satori(
  { type: "div", props: { style: { display: "flex", width: 64, height: 64, alignItems: "center", justifyContent: "center", fontFamily: "Serif", fontWeight: 600, fontSize: 38, color: pal.accent, paddingTop: 2 }, children: "P" } },
  { width: 64, height: 64, fonts: [{ name: "Serif", data: font, weight: 600, style: "normal" }] },
);
const glyph = [...glyphSvg.matchAll(/<path[^>]*\/>/g)].map((m) => m[0]).join("");
if (!glyph) throw new Error("satori wrote no glyph path");

// Rosette: a rose curve traced in thin strokes, the same engraved motif as the guilloche band, small enough to sit behind the P.
const rosette = [0, 1, 2].map((k) => {
  let d = "";
  for (let i = 0; i <= 360; i += 3) {
    const t = (i * Math.PI) / 180;
    const r = 13 + 8 * Math.abs(Math.cos(5 * t + k * 0.21));
    d += `${i === 0 ? "M" : "L"}${(32 + r * Math.cos(t)).toFixed(2)} ${(32 + r * Math.sin(t)).toFixed(2)} `;
  }
  return `<path d="${d}Z" fill="none" stroke="${pal.rule}" stroke-width="0.6" opacity="0.8"/>`;
});

const svg = [
  `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">`,
  `<rect width="64" height="64" rx="12" fill="${pal.paper}"/>`,
  ...rosette,
  `<circle cx="32" cy="32" r="28" fill="none" stroke="${pal.accent}" stroke-width="3"/>`,
  `<circle cx="32" cy="32" r="23.5" fill="none" stroke="${pal.accent}" stroke-width="1"/>`,
  glyph,
  `</svg>`,
].join("");
writeFileSync(join(out, "icon.svg"), `${svg}\n`);

const png = (px) => Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: px } }).render().asPng());

// ICO with one PNG entry: 6-byte header (reserved 0, type 1, count 1) + 16-byte directory entry + the PNG.
const ico = (px, data) => {
  const head = Buffer.alloc(22);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(1, 4);
  head.writeUInt8(px >= 256 ? 0 : px, 6);
  head.writeUInt8(px >= 256 ? 0 : px, 7);
  head.writeUInt16LE(1, 10); // colour planes
  head.writeUInt16LE(32, 12); // bits per pixel
  head.writeUInt32LE(data.length, 14);
  head.writeUInt32LE(22, 18);
  return Buffer.concat([head, data]);
};
writeFileSync(join(out, "favicon.ico"), ico(sizes.favicon, png(sizes.favicon)));
writeFileSync(join(out, "apple-touch-icon.png"), png(sizes.apple_touch));
console.log(`icons written: icon.svg, favicon.ico (${sizes.favicon}px), apple-touch-icon.png (${sizes.apple_touch}px)`);

// Mini app icon and splash (J2g, ADR 0057; sizes and paths from config/miniapp.json): the same seal on the paper colour, written as
// an RGB PNG with no alpha channel, which the mini app specification asks for the icon.
const miniapp = JSON.parse(readFileSync(join(root, "config/miniapp.json"), "utf8"));
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
const opaquePng = (px) => {
  const img = new Resvg(svg, { fitTo: { mode: "width", value: px }, background: pal.paper }).render();
  const rgba = img.pixels;
  const rows = Buffer.alloc(img.height * (img.width * 3 + 1));
  for (let y = 0, o = 0; y < img.height; y++) {
    rows[o++] = 0; // filter: none
    for (let x = 0; x < img.width; x++, o += 3) rgba.copy(rows, o, (y * img.width + x) * 4, (y * img.width + x) * 4 + 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.width, 0);
  ihdr.writeUInt32BE(img.height, 4);
  ihdr.writeUInt8(8, 8); // bit depth
  ihdr.writeUInt8(2, 9); // colour type 2: RGB, no alpha
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
};
for (const [key, path] of [["icon", miniapp.icon_path], ["splash", miniapp.splash_path]]) {
  const file = join(out, ...path.split("/").filter(Boolean));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, opaquePng(miniapp.sizes[key]));
}
console.log(`mini app images written: ${miniapp.icon_path} (${miniapp.sizes.icon}px), ${miniapp.splash_path} (${miniapp.sizes.splash}px), RGB without alpha`);
