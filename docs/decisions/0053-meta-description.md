# 0053 Plain meta description next to the Open Graph tags

Date: 2026-12-09

## Context
Every HTML page carried `og:description` (ADR 0023) but no `<meta name="description">`. Search engines and link checkers
read the plain tag from the raw HTML, and the submission checker reported it missing on `https://pegang.sasateguh.com/`.

## Decision
- `apps/api/src/web/og.ts` writes `<meta name="description">` with the same `og.description` line from
  `config/i18n/en.json` that already fills `og:description`, on every page that gets tags (site, `/t/<symbol>`, `/p/<address>`).
- Tags whose key starts with `og:` use `property=`; every other key (`description`, `twitter:*`) uses `name=`.
- `apps/api/test/web/og.test.ts` holds the tag in the tag set and in the served head of `/` and `/tokens`; it fails on the
  previous `og.ts`.

## Rollback
Revert the commit; the Open Graph tags are unchanged either way.
