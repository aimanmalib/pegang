# 0059: Submission form text and the repo-or-docs link

Date: 2026-12-10. Status: accepted.

## Context

The fourth review round rewrote the Pegang answers for the final form (one liner, project details, core metrics, support
needed). The form also asks for a "Github Repo / technical docs link", and the repository stays private until the submission gate
opens it. A private repo link would show judges a 404.

## Decision

- `docs/hantar/BORANG.md` carries the reviewed text as written. Numbers that change from day to day are named slots filled by
  `scripts/hantar/fill.mjs` on the day: site counts from `evidence/measured/stats-*.json` (now with skill file reads), chain
  counts from `evidence/measured/sepolia-audit-*.json` (block number grouped with commas), and the NVDAc holder count with its
  date from the newest `evidence/bip/holders-*.json`.
- One change from the reviewed text: each chain count says "Base Sepolia testnet", not "Base Sepolia", because every chain number
  in public text must carry the testnet label. `tests/docs/borang.test.ts` checks it line by line.
- `fill.mjs` picks the link field when it runs: `https://github.com/<repo>` only when `gh repo view` reports `PUBLIC`; otherwise
  the first of `config/submission.json` `repoOrDocs.docsLinks` that answers HTTP 200 (measuring header on). An unknown visibility
  counts as private; no usable link leaves the slot missing and the page exits 1.

## Rollback

Restore the previous `BORANG.md` section text and the fixed `https://github.com/aimanmalib/pegang` line; remove
`repoOrDocs` from `config/submission.json`.
