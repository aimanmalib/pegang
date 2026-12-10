# 0061: Bankr catalog status read from config

Date: 2026-12-10. Status: accepted.

## Context

The Pegang skill was submitted to the Bankr skills catalog as a pull request (BankrBot/skills#915). The submission form, the
`/bankr` page and the READMEs should point to it without claiming more than the pull request shows: it is under review, not listed.

## Decision

- `config/bip.json bankrSkill` holds the PR link, its state and the form sentence for each state (`formText.open`,
  `formText.merged`). `fill.mjs` fills the `{bankr_catalog}` slot of `docs/hantar/BORANG.md` from it.
- The `/bankr` page reads the same link and state (`apps/web/src/bankrCatalog.ts`) and the words from `config/i18n`
  `bankrPage.catalog`. Only `open` and `merged` show a line; any other state shows nothing.
- The old page note "not listed in any third-party catalog" is removed; the note keeps "not affiliated with or endorsed by Bankr".
- The fill test that kept `github.com` out of every field while the repo is private now checks for the repo's own URL. The rule
  in ADR 0059 protects the private repo link; a public third-party PR link is allowed.

## Rollback

Set `bankrSkill.state` to anything other than `open`/`merged`: the form slot stays missing (fill.mjs exits 1 until the sentence is
removed from BORANG.md) and the page line disappears.
