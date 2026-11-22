# 0023: Public link preview (site card, icons, og and twitter tags)

Status: accepted (2026-11-22, M1 of the public meta follow-up)

## Context
A link to pegang.sasateguh.com shared in WhatsApp, Telegram, X or LinkedIn showed no icon, title or picture. Measured on
22 Nov 2026: `/favicon.ico` fell through to the web app page (text/html), and the served `<head>` of `/` had only charset,
viewport and `<title>`. `ogTags` (PRD 4.12) tagged `/p/<address>` and `/t/<symbol>` only. robots.txt already allows all bots.

## Decision
- `ogTags` gets a default branch: every HTML page without its own tags (`/`, `/tokens`, `/feed`, `/about`, unknown paths)
  carries `og:title` (`og.siteTitle`, the same text as the public `home.title`), `og:description` (the existing
  `og.description`), `og:image` (absolute, `web.public_url` + `web.og.image_path`), `og:image:width`/`height`/`alt`,
  `og:url`, `og:site_name`, `og:type` website and `twitter:card` summary_large_image. `/t/<symbol>` keeps its title and now
  points at the site card; `/p/<address>` keeps its holder card. `og:url` only echoes simple paths; anything else is the root.
- `GET /og/site.png[?lang=ms]` (`apps/api/src/web/site-card.ts`) renders the site card with the pass card renderer (satori +
  resvg, same fonts, `pass.card_palette`, guilloche band): the Pegang name, the host, the home title, the og description and
  the fixed card disclaimer. Size, path, byte budget (300 KB, the WhatsApp limit) and cache-control come from
  `limits.json web.og`. It is rendered once per language and kept in memory; a test measures the bytes. Tags stay in English,
  the site's default language (crawlers send no language choice); the BM card exists for parity.
- Icons: `apps/web/public/icon.svg` is a seal in the card palette (double accent ring, rule-colour rosette, a Source Serif "P"
  converted to a path so no font is needed). `scripts/og/icons.mjs` writes it and, with resvg, `favicon.ico` (one 32 px PNG in an
  ICO container) and `apple-touch-icon.png` (180 px); sizes from `web.og.icon_sizes`. All three are committed and linked from
  `apps/web/index.html`; fastify-static serves them as images. No new dependencies.
- No change to the page body, robots.txt, `x-robots-tag` or index settings.

## Reverting
Drop the default branch in `apps/api/src/web/og.ts`, the `registerSiteCard` call in `server.ts` and the three `<link>` lines in
`apps/web/index.html`; or roll the deploy back with `deploy/deploy.sh --rollback`.

## Deploy (M2)
Live as `212bde1-202611221755`. The Vite entry chunk hash changed (`index-D9yLsZGQ.js` → `index-_M-KN0MI.js`) because the bundle
embeds `config/i18n/*.json` and the new `og` keys are in it; a token diff of the two bundles shows only those keys and the cascaded
lazy-chunk names. The CSS file is byte-identical and the WebKit iPhone 13 home screenshot matches the baseline pixel for pixel.
