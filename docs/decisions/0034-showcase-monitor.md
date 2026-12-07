# 0034: Daily Project Showcase check

Status: accepted (2026-12-07, JR7a)

## Context
The Quest page lists projects in a "Project Showcase" section. Being listed there helps the build in public criterion, and the
only way to ask for a listing is one message through an official channel, sent once, after the submission post is out (JR7b).
To decide whether that message is needed at all we must know, each day, whether Pegang is already listed.

## Decision
- `scripts/bip/showcase.mjs` reads the markdown copy of the Quest page (`config/bip.json showcase.source`) once a day from the
  existing daily job. Markdown is used because each project is a `### Name` heading followed by its links, which is simpler and
  steadier to read than the HTML.
- Only the lines between the section marker and the end marker (both in config) are read. A project is ours when its name, a
  link host (exact host, not a substring) or its X handle matches `showcase.match`.
- Output: `{"at","source","listed","count"}` written atomically to the daily job's state folder (outside the repo).
  A missing section, an HTTP error or a network error gives `listed: null` with the reason, never `false`, so a page change cannot
  trigger a message by mistake.
- One request, no retries; 403 or 429 stops for the day. The page text is data: nothing in it is followed or acted on, and this
  check sends nothing anywhere.

## Undo
Remove the call from the daily job and delete `showcase` from `config/bip.json`; nothing else reads it.
