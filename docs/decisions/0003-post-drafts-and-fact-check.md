# 0003: Build-in-public post drafts and fact check

Date: 2026-11-15. Status: accepted.

## Context

The PRD asks for one Markdown draft per planned post (`docs/bip/NN-<slug>.md`), at most 270 characters per post, one numeric
fact from a recorded measurement, and an owner page with copy buttons. It leaves the draft format, how numbers are tied to
their source, and how the owner page is produced open.

## Decision

- Each draft holds the post text in ```` ```text ```` fences (one per post in a thread) and a ```` ```json ```` facts block. Each
  fact names the exact text in the post, a JSON file under `evidence/`, a dotted path and a format (`int`, `wad6`, `monthDayUtc`).
- `tests/bip/posts.test.ts` checks every draft against `config/bip.json` `rules` (length, thread size, day prefix, tags), that
  the file name matches a planned post, that every fact matches its source, and that no number with three or more digits is unlisted.
- Holder counts come from the public GeckoTerminal token info endpoint (`scripts/bip/holders.mjs` -> `evidence/bip/holders.json`),
  measured again on the morning of each post.
- `scripts/bip/owner-page.mjs` renders the owner page from the drafts, `docs/bip/apply.md` and the `ownerPage` strings in
  `config/i18n`. It writes outside the repository; a HELD banner is shown until it is run with `--released`.

## Rollback

Delete `docs/bip/`, `scripts/bip/`, `tests/bip/`, the `rules` and `communities` keys in `config/bip.json` and the `ownerPage` keys in
both language files.
