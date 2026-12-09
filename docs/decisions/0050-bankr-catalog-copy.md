# 0050: The Bankr catalog submission is generated from the skill template

Date: 2026-12-09 · Status: accepted · Extends: 0027

## Context

The owner approved one pull request that adds Pegang to the `BankrBot/skills` catalog. A catalog folder needs `SKILL.md` (front
matter `name` and `description`), `catalog.json` (`schemaVersion`, `slug`, `provider`, `providerUrl`, `logo`, `demo`, `setup`,
`install`) and, optionally, a square `logo.svg`; most submissions also add one row to the catalog README table. The skill text
already lives in `content/bankr/pegang/SKILL.md` and the API fills it for `/bankr/SKILL.md` (ADR 0027).

## Decision

- The catalog files are templates next to the skill: `content/bankr/pegang/catalog.json`, `content/bankr/catalog/README-row.md`
  and `content/bankr/catalog/PR.md` (title on line 1, then the body). They use the same `{{slot}}` values, so the public URL and
  the request limit come from `config/`, not from the text.
- `apps/api/src/v1/bankr-catalog.ts` builds every file with the same `skillMd()` fill as the served skill; `skillValues()` in
  `setup.ts` is now the one place the values are read. The logo is a copy of the site mark `apps/web/public/icon.svg` (ADR 0023);
  no second drawing.
- `node scripts/bankr/catalog.mjs` writes the copy to `evidence/bankr-catalog/` (`pegang/` is the folder to copy into the catalog);
  `--check` exits 1 on drift. `tests/bankr/catalog.test.ts` fails when the committed copy differs from the build, when a slot is
  left unfilled, when the slug, front matter `name` and folder differ, when a `catalog.json` key is missing or extra, when a path
  is not a GET route of `content/api/openapi.json`, or when a text matches `aiMentionPatterns`.
- `SKILL.md` gains a second example (a wallet the user gives). The demo in `catalog.json` uses placeholders (`<multiplier>`,
  `<readBlock>`), not figures, so it cannot go stale.

## Rollback

Delete `evidence/bankr-catalog/`, `scripts/bankr/`, `tests/bankr/`, `content/bankr/catalog/`, `content/bankr/pegang/catalog.json`,
`apps/api/src/v1/bankr-catalog.ts` and the three `bankr*` keys added to `SKILL_FILES`. The served skill is unchanged by the rollback
apart from the second example.
