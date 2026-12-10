# 0063: The agent at work in the hero, and a night ledger theme

Date: 2026-12-10. Status: accepted. Row: J4f (replaces J2o).

## Context

Judges asked to see the agent working on the first screen, and for a dark mode. The design direction (a modern stock
certificate: paper, ink, one green) is locked by PRD 4.11 and `docs/DESIGN.md`.

## Decision

- The hero carries, under the lookup form: a count of the notices the agent has written, read from the public `/v1/stats`
  answer (the site sends `x-pegang-client: web`, so the read is not counted as program usage), then the proof card and the
  latest notices (JR4), then one real MCP `tools/call` and its shortened answer from `content/examples/mcp-call.json`. The call
  was made once against the live server with `x-pegang-measure: 1`, so it is not counted as usage either.
- Page body order: how it works, then proof (the number strip), then the four MCP tools with a link to `/skill.md`, then the
  share card, what Pegang does not do, and questions.
- Dark theme: the same certificate on dark stock. One extra token block, `:root[data-theme="dark"]`, sets every colour token
  the paper theme sets (a test holds the two lists equal and every text pair at WCAG AA). `public/theme.js` (a same-origin
  script, allowed by the CSP) sets `data-theme` before the first paint from the saved choice (`localStorage` `pegang.theme`),
  else `prefers-color-scheme`; the header switch saves a choice. New tokens `--card`, `--device`, `--device-edge` replace the
  two hard-coded card colours and keep the drawn phone dark in both themes.
- No filter, blur or backdrop filter; no animation.

## Rollback

Remove the `<script src="/theme.js">` line from `apps/web/index.html`: every page falls back to the paper theme. The hero
pieces are three components in `apps/web/src/pages/HomeAgent.tsx`; removing their tags restores the previous home page.
