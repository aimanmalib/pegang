// deploy/traefik.yaml.tmpl: the compress middleware must skip every media type served from apps/web/public/media. A gzipped
// MP4 loses its byte ranges (the proxy answers a Range request with the whole compressed body), and Safari plays video only
// from ranges. Measured on 2026-12-05: the home clip came back as `content-encoding: gzip` and 200 to `Range: bytes=0-99`.
import { readFileSync, readdirSync } from "node:fs";
import { extname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const TMPL = readFileSync(resolve(__dirname, "../../deploy/traefik.yaml.tmpl"), "utf8");
const MEDIA = resolve(__dirname, "../../apps/web/public/media");
const TYPES: Record<string, string> = { ".mp4": "video/mp4", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

function excluded(): string[] {
  const m = TMPL.match(/excludedContentTypes:\s*\[([^\]]*)\]/);
  expect(m, "compress middleware lists excludedContentTypes").not.toBeNull();
  return (m?.[1] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

describe("traefik route template", () => {
  it("does not compress any media file type the site serves, video included", () => {
    const types = excluded();
    expect(types).toContain("video/mp4");
    for (const f of readdirSync(MEDIA)) {
      const type = TYPES[extname(f).toLowerCase()];
      expect(type, `known media type for ${f}`).toBeDefined();
      expect(types).toContain(type);
    }
  });
});
