# 0018: Submission images live in evidence/submission

Status: accepted (2026-11-16, P4d)

## Context

The submission material list (PRD 8.1) names an `img/` folder next to `docs/hantar/` for the logo, five screenshots and the
architecture diagram. The repository's path policy allows Markdown under `docs/` but binary files only under `evidence/`.

## Decision

The logo (`logo.svg` and `logo-512.png`) and the five screenshots live in `evidence/submission/`, written by
`scripts/hantar/shots.py` from the live site. The architecture diagram stays at `evidence/architecture.png` and is not copied.
`docs/hantar/GALERI.md` lists every image with its path and caption.

## Consequences

One place for binary evidence; the README and the gallery point there. Moving them later is a path change in three Markdown
files and the script.
