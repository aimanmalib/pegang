# 0070 One video in the README header; outside use before chain counts in the form

Date: 2026-12-11. Status: accepted.

## Context

The README header carried two links to the same 116 s demo (Loom on the video line, YouTube in the links row). The
house check PL-40 warns on more than one video in the first 60 lines: a judge asks which one to watch. The reviewed
round 5 text (T1 to T3) asks for the One liner to say what the agent does every five minutes, for Core metrics to lead
with use from outside the project (the chain line, still 0 from holders, stays stated), and for a dated line on the
Bankr catalog pull request in Project Details (iii).

## Decision

- `config/bip.json readme.demoVideo.url` is the Unlisted YouTube copy, the one header link ("▶︎ video, 116 s").
  `demoVideo.loom` holds the Loom copy. `scripts/bip/readme-bip.mjs` writes both copies into a new Video section
  (`<!-- videos:start -->` block) further down both READMEs. The `youtube` header block is removed.
- A test holds each README header to exactly one video link, the configured one.
- `docs/hantar/BORANG.md`: One liner = T1 with `{tokens}` measured on the day; Core metrics in T2 order with every
  number a slot; T3 appended to (iii). `metricsOrderProblems` in `scripts/hantar/fill.mjs` checks the order and that
  the chain line is present; `fill.mjs` exits 1 otherwise.

## Rollback

Set `demoVideo.url` back to the Loom link and drop `loom`; the Video section then lists the one copy. The BORANG text is
plain Markdown and can be reverted on its own.
