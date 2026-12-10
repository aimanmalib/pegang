# 0057. Base App / Farcaster mini app: manifest, embed tags and ready call behind one flag

Date: 2026-12-10. Status: accepted.

## Context

Pegang should open inside the Base App and other Farcaster clients as a mini app, so a holder who sees a Pegang link in a feed
can open their wallet view without leaving the app. The mini app specification (miniapps.farcaster.xyz, version 1) asks for a
domain manifest at `/.well-known/farcaster.json`, an `fc:miniapp` meta tag on shareable pages, and a `ready()` call from the
mini app SDK so the host hides its splash screen. The project has no Farcaster account, so it cannot sign an
`accountAssociation`.

## Decision

- `apps/api/src/web/miniapp.ts` builds the manifest `miniapp` object and the embed tags. Paths, sizes, category, tags, the embed
  pages and the allowed frame ancestors are in `config/miniapp.json`; names and descriptions in `config/i18n` (`miniapp`,
  English used in the manifest); the splash colour is `limits.json pass.card_palette.paper`.
- Everything sits behind `config/flags.json miniapp` (off in this change; the deploy row turns it on). With the flag off the
  manifest path answers 404 (no SPA fallback under `/.well-known/`), the 3:2 card route is not registered, pages carry no embed
  tag and the web app never loads the SDK.
- No `accountAssociation`: without it the app opens from its URL or an embed and is not found through search. `webhookUrl` is
  left out while `webhook_path` is null, so hosts do not post notification events to a route that does not exist yet.
- The embed (`fc:miniapp`, plus `fc:frame` with `launch_frame` for clients that read the older name) is on `/`, `/t/<symbol>` and
  `/w/<address>`; its button launches the same page. The image is the existing site card rendered at 1200 x 800 (3:2) at
  `/og/miniapp.png`.
- Icon (1024 px) and splash (200 px) are written by `scripts/og/icons.mjs` from the Pegang seal as RGB PNGs without alpha.
- While the flag is on, CSP `frame-ancestors` opens from `'none'` to `'self'` plus the Farcaster and Base App web origins in
  config, since web clients show mini apps in a frame. The pages have no write action that a frame could trigger without a
  wallet signature.
- `@farcaster/miniapp-sdk` (0.4.0, MIT) is imported dynamically in `apps/web/src/miniapp.ts`; `ready()` runs once, only when
  `sdk.isInMiniApp()` is true.
- Tests validate the manifest and embeds with the official zod schemas from `@farcaster/miniapp-core` (0.7.0, dev dependency).

## Consequences

- Turning the flag off is the way back; no data is stored.
- A Farcaster account later only adds `accountAssociation` (config change plus a signed header) and makes the app searchable.
