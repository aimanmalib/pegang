import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import media from "../../../content/media/home.json";
import { messages, type Lang } from "../src/i18n";
import { UiContext } from "../src/ui";
import { HeroShot, HomeClip, HomeReference } from "../src/pages/HomeMedia";

const MEDIA = join(__dirname, "../src/media");
const render = (lang: Lang, el: ReactElement) =>
  renderToStaticMarkup(createElement(UiContext.Provider, { value: { lang, t: messages(lang), meta: null, setLang: () => {} } }, el));

describe("home media (H4)", () => {
  it("ships a wallet capture and a link card per language, each within the byte budget", () => {
    const files = readdirSync(MEDIA).filter((f) => f.endsWith(".webp")).sort();
    expect(files).toEqual(["card-en.webp", "card-ms.webp", "wallet-en.webp", "wallet-ms.webp"]);
    for (const f of files) {
      const bytes = statSync(join(MEDIA, f)).size;
      expect(bytes).toBeGreaterThan(0);
      expect(bytes).toBeLessThanOrEqual(media.max_kb * 1024);
      expect(readFileSync(join(MEDIA, f)).subarray(8, 12).toString("latin1")).toBe("WEBP");
    }
  });

  it("frames the capture in an SVG phone with an accessible name and links to the captured wallet", () => {
    for (const lang of ["en", "ms"] as const) {
      const html = render(lang, createElement(HeroShot));
      expect(html).toMatch(/<svg class="phone"[^>]*role="img"[^>]*aria-label="[^"]+"/);
      expect(html).toContain(`wallet-${lang}`);
      expect(html).toContain(`href="/w/${media.wallet}"`);
      expect(html).not.toMatch(/perspective|blur/);
    }
  });

  it("lists what Pegang does not do and the questions in both languages, with the card image given alt text", () => {
    for (const lang of ["en", "ms"] as const) {
      const t = messages(lang).home;
      const html = render(lang, createElement(HomeReference));
      for (const v of Object.values(t.not)) expect(html).toContain(v);
      expect(html.match(/<details>/g)).toHaveLength(Object.keys(t.faq).length / 2);
      expect(html).toContain(`alt="${t.cardAlt}"`);
      expect(html).toContain(`card-${lang}`);
    }
  });

  it("serves the configured demo clip same-origin from public/, as an MP4 within its byte budget, with a poster", () => {
    const clip = media.clip as { src: string; poster: string } | null;
    if (clip === null) {
      expect(render("en", createElement(HomeClip))).toBe("");
      return;
    }
    const PUBLIC = join(__dirname, "../public");
    for (const src of [clip.src, clip.poster]) expect(src).toMatch(/^\/media\/[a-z0-9.-]+$/);
    const mp4 = readFileSync(join(PUBLIC, clip.src));
    expect(mp4.subarray(4, 8).toString("latin1")).toBe("ftyp");
    expect(mp4.length).toBeLessThanOrEqual(media.clip_max_kb * 1024);
    expect(readFileSync(join(PUBLIC, clip.poster)).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    for (const lang of ["en", "ms"] as const) {
      const html = render(lang, createElement(HomeClip));
      expect(html).toContain(`src="${clip.src}"`);
      expect(html).toContain(`poster="${clip.poster}"`);
      expect(html).toContain(`aria-label="${messages(lang).home.clipLabel}"`);
      expect(html).not.toMatch(/autoplay/i);
    }
  });
});
