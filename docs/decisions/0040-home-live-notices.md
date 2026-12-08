# 0040 Home page first screen: agent proof card and live notices strip

Date: 2026-12-08 · Status: accepted · Slice: JR4

## Context

Round 1 judging read the home page as static: the agent's work (notices) and the proof notice sat far below the first screen on a
phone, under the phone figure and the clip. The plan asks for a strip of the latest notices under the hero, read from
`/feed.json`, with the proof card above the fold on a 390 px phone.

## Decision

- New hero grid area `live` between the lookup form and the phone figure (phone), and under the form in the left column beside the
  phone figure (1024 px and up). It holds the proof card first, then the strip.
- The proof card (`components/Proof.tsx`) is now compact: the gap figure, one sentence, the notice link, and the Base Sepolia
  (testnet) `distinctUsers` line only when above 0 and `flags.mint_ui` is on. The recorded and effective times move into the
  gap figure's source note. The older full proof section further down the page is removed so the proof is shown once.
- The strip reads `/feed.json` in the browser (`apps/web/src/live.ts`): day groups are unfolded, notices sorted newest first,
  `count` kept. Each row links `/n/<id>`; a notice posted on chain also links its explorer transaction, labelled by network.
  Each row shows symbol, kind, block and relative time (`Intl.RelativeTimeFormat` in the page language).
- `/feed.json` and `/api/feed/notices` items gain `block` (from the stored notice document). Additive; no field removed.
- `config/limits.json web.liveStrip` holds `count`, `refresh_s` and `retry_s`; the API reports it in `/api/meta` as
  `liveStrip`; `null` hides the strip. The page sends `x-pegang-client: web` so the reads are not counted as program calls.
- Loading shows `count` fixed-height placeholder rows and the list area keeps `count` rows of height in every state, so the
  phone figure below does not move. A failed read with no list shows an error line and a "Try again" button; a failed refresh
  keeps the last list and says so. No animation and no visual effects.

## Checks

- `apps/web/test/home-live.test.ts`: groups unfolded and sorted, count from config, relative time EN/BM, placeholder rows equal
  to `liveStrip.count`, proof before strip, users line only above 0.
- `apps/api/test/agent/routes.test.ts`: `/feed.json` items carry `block`.
- `e2e/home_live.py`: Chromium 1440, WebKit iPhone 13 and WebKit 320 px, EN and BM; proof card ends within the first 844 px on
  the iPhone run; the phone figure does not move when a held-back feed arrives; error state with `/feed.json` aborted; no
  horizontal overflow, no console errors.

## Rollback

Set `web.liveStrip` to `null` to hide the strip; revert this commit to restore the old proof section.
