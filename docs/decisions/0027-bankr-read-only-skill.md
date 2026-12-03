# 0027: The Bankr skill is a read-only template in content/, served by the API

Date: 2026-12-03 · Status: accepted

## Context

The pre-submission plan (H8, optional) asks for a read-only skill that agents built on Bankr can load, over `/v1` only (GET, no
key, no trading or advice), and a `/bankr` page in EN and BM that explains it. Sending the skill to the third-party catalog
repository is out of scope: it needs the owner's own approval and is not part of this build.

## Decision

- The skill lives at `content/bankr/pegang/SKILL.md` (front matter `name` and `description`, then Markdown), the folder shape
  a skills catalog uses, so the same file can be copied as is if the owner ever approves a submission.
- It is a template with the same `{{slot}}` values as `/skill.md` (public URL, chain id, request limit, disclaimer).
  `skillMd()` now takes the file name; an unknown slot still fails at start. The API serves the filled file at
  `/bankr/SKILL.md` with open CORS and `text/markdown`.
- It names only the GET routes of `/v1`. A test reads the served file and fails when it names a route that is not a GET in
  `content/api/openapi.json`, when it names any other method, or when a GET route of the API is missing from it.
- `content/bankr` is on the forbidden-phrase scan list (`limits.json language.forbiddenPhraseScan`).
- The `/bankr` page text is in `config/i18n` (`bankrPage`); `/docs` links to it.

## Rollback

Remove the `/bankr/SKILL.md` route and the `/bankr` case in `App.tsx`; the template and page text can stay unused.
