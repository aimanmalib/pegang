# 0068 Phone nav wraps; form controls and code use the house faces

Date: 2026-12-11. Status: accepted.

Supersedes: the phone nav rule from slice JR4 (one sideways-scrolling row with an edge fade), which had no ADR of its own.

## Context

The round 5 review counted four type families on pegang.sasateguh.com (the house sans, serif and mono plus the
browser default on buttons and inputs, shown as `-webkit-standard` in WebKit and Arial in Chromium) and read the phone
nav as cut off at the right edge: the edge fade hides part of a link until the row is scrolled. A browser check of
the old build also found the browser `monospace` on bare code elements and, at 320 px in Malay, the last link
("Tentang") outside the viewport.

## Decision

- `button, input, select, textarea { font: inherit }` and `code, kbd, pre, samp { font-family: var(--mono) }` in the
  base styles. Rules with their own `font` still win.
- Below 40rem the nav links wrap onto a second row. No scroll, no mask. The header grows by one tap row only when the
  links do not fit (320 px; 390 px stays on one row with the default flags).
- `e2e/web_shots.py` fails on more than three rendered type families on any page and, on phones, on a main nav link
  outside the viewport or covered. Both checks were red on the old build.

## Way back

Revert the two CSS blocks and the nav block in `apps/web/src/styles/header.css`; the checks then fail by design.
