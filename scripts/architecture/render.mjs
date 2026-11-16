// Renders evidence/architecture.svg to evidence/architecture.png with resvg (no browser). The SVG asks for DejaVu fonts,
// so the PNG is rendered on a machine that has them; the committed PNG is the reference for docs/ARCHITECTURE.md.
// Usage: node scripts/architecture/render.mjs  (from the repo root, after pnpm install)
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../apps/api/package.json', import.meta.url));
const { Resvg } = require('@resvg/resvg-js');
const svg = readFileSync(new URL('../../evidence/architecture.svg', import.meta.url), 'utf8');
const png = new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' } }).render().asPng();
writeFileSync(new URL('../../evidence/architecture.png', import.meta.url), png);
console.log(`evidence/architecture.png ${png.length} bytes`);
