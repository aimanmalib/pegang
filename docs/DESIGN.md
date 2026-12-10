# Pegang design brief

Direction is locked by PRD 4.11: a modern stock certificate. Calm and exact, never a trading screen.

## Principles

1. **Paper, ink, one green.** Warm light paper background, dark ink text, one deep green accent used for links, focus and the
   "verified" mark. No other hues except a muted rust used only for stale or paused states.
2. **Numbers are set like a certificate.** Every figure uses the serif face with tabular lining figures, right-aligned in tables.
   Labels are small caps sans. Addresses and blocks use the mono face, always shortened in display.
3. **Every number says where it came from.** A number is a button; tapping it opens a short "Source" note (block, contract,
   feed, time). Nothing is shown without a source line.
4. **Guilloche is static SVG.** A fine engraved rosette band sits in the page head and on cards. It is one inline SVG with
   thin strokes in the ink colour at low opacity. No CSS filters, no blur, no backdrop filter, no animation of any effect.
5. **Mobile first.** Designed at 390 px for wallet browsers, holds at 320 px, opens to a two-column ledger at 1024 px and up.

## Tokens (`apps/web/src/styles/tokens.css`)

| Token | Use |
|---|---|
| `--paper` `--paper-deep` | page and card surfaces |
| `--ink` `--ink-soft` | text; soft ink reaches AA (4.5:1) on both papers |
| `--rule` | hairlines and table rules |
| `--green` `--green-ink` | accent; links, focus ring, verified seal |
| `--rust` | stale, paused, unavailable |
| `--serif` `--sans` `--mono` | Source Serif 4, IBM Plex Sans, IBM Plex Mono; all self-hosted from `@fontsource` packages |
| `--space-1..6`, `--radius` | spacing scale and the single corner radius |

## Night ledger (dark theme)

The same certificate printed on dark stock: warm near-black paper, cream ink, a lighter green. Set by `data-theme="dark"` on
`<html>` (saved choice, else the device setting; header switch beside the language button). Tokens: the
`:root[data-theme="dark"]` block in `tokens.css` sets every colour token; `--card` is raised paper (fields, certificate face),
`--device` / `--device-edge` keep the drawn phone dark in both themes. Every text pair holds AA (ADR 0063).

## Layout

- Header: wordmark, language switch (EN / BM), compact nav. No glass effect; solid paper. Scroll lock, if ever needed, goes on `html`.
- Footer on every page: the fixed disclaimer, "Pool data: GeckoTerminal", "Built on Base" as text only.
- US visitors (trusted `cf-ipcountry`, `us_block_mint`): a plain notice strip under the header; pass buttons are not shown.
- Grids use `min-width: 0` on children; flex children that hold long text use `max-width: 100%` and `overflow-wrap: anywhere`.

## Do not

- No Base blue, no Base or Coinbase logo, no company logos.
- No buy, sell, trade or swap wording or links; no price direction colours (green up / red down).
- No `filter`, `backdrop-filter`, blurred previews or animated gradients.
- No hard-coded copy: all text from `config/i18n/{en,ms}.json`.

## Accessibility

- Contrast AA for all text, checked in the browser test on `/`, `/w` and `/t` in both languages.
- Focus ring: 2 px solid `--green` with 2 px offset, never doubled.
- Source notes are native `<details>` so they work without script and with a screen reader.
