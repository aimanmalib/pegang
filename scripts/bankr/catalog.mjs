// Writes the Bankr skills catalog submission to evidence/bankr-catalog/ (ADR 0050) from the templates in content/bankr/ and the
// values in config/, with the same fill the API uses for /bankr/SKILL.md (apps/api/src/v1/bankr-catalog.ts, loaded through tsx).
// Run after changing a template or a config value: node scripts/bankr/catalog.mjs. --check exits 1 when the committed copy differs.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(join(root, "apps/api/package.json"));
const { tsImport } = await import(pathToFileURL(require.resolve("tsx/esm/api")).href);
const here = import.meta.url;
const { skillValues } = await tsImport(join(root, "apps/api/src/v1/setup.ts"), here);
const { bankrCatalogFiles } = await tsImport(join(root, "apps/api/src/v1/bankr-catalog.ts"), here);

const out = join(root, "evidence", "bankr-catalog");
const files = bankrCatalogFiles(skillValues());
const check = process.argv.includes("--check");
let drift = 0;
for (const [rel, body] of Object.entries(files)) {
  const path = join(out, rel);
  if (check) {
    if (!existsSync(path) || readFileSync(path, "utf8") !== body) {
      console.error(`drift: evidence/bankr-catalog/${rel}`);
      drift += 1;
    }
    continue;
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  console.log(`wrote evidence/bankr-catalog/${rel}`);
}
if (drift) process.exit(1);
