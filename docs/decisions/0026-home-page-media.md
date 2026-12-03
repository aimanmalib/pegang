# 0026: Home page media are captured from the live product; the phone frame is SVG

Date: 2026-12-03 · Status: accepted

## Context

The pre-submission plan (H4) asks the home page to show real product media: a wallet page in a phone frame, the real
share card, a "What Pegang does not do" list and questions, a brand mark in the header, and a clip slot for the v2 demo.
The Holder Pass share card only exists once the pass contract is live (`mint_ui` is off), so it cannot be shown yet.

## Decision

- `scripts/media/home-media.py` captures, per language, the wallet page of `content/media/home.json` `wallet` in WebKit
  with the iPhone 13 screen (390 x 844) and the site link preview card (`limits.json web.og.image_path`, the image every
  shared Pegang link shows). ffmpeg converts both to WebP in `apps/web/src/media/`; the script fails over `max_kb`.
  The manifest records the capture time and base URL, which the caption shows.
- Vite imports the files, so they ship under hashed names (the cache-busting the plan asks of `?v=<hash>`).
- The phone is drawn in SVG around the screenshot (`PhoneFrame`): no CSS perspective, filter or blur (WebKit draws
  neither reliably). The brand mark is the drawing of `public/icon.svg` without its guilloche petals.
- The share card shown is the site link preview card, not a Holder Pass card, because the pass is not live.
- The clip slot renders a `<video>` only when `content/media/home.json` `clip` is set (`{ src, poster }`); it is null
  until the v2 demo exists. Video is same-origin, so the CSP stays as it is.

## Consequences

Re-run the capture script after a change to the wallet page or the card; the test checks four WebP files within budget.
To undo, remove `HeroShot` and `HomeReference` from `Home.tsx`.
