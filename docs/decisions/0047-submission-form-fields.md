# 0047: Submission draft follows the final form, field by field

Status: accepted (9 Dec 2026)

## Context
`docs/hantar/BORANG.md` was written before the final form was published. It guessed fields from the event page ("project ID,
Builder Code, live product, demo, posts and traction data") and carried three traction versions (A mainnet, B none, S testnet).
The final form (read 9 Dec 2026) has 25 fields, several with fixed options, and asks for the owner's legal name and Telegram handle.

## Decision
- `tests/fixtures/borang-medan.json` keeps the form's labels, required flags and options in form order, with the matching BORANG
  section heading. No answers in it.
- BORANG.md has one `## ` section per form field in that order, then the submission post text. The A/B/S versions and the
  Project ID section are gone: the contracts are on Base Sepolia only, and the form never asked for an ID.
- `config/submission.json` holds what the code needs: where the owner's details come from (fact register, `fakta dapat <id> <key>
  --json`), the form's tokenized stock boxes, the SPXCc to SPCXc alias, and how many progress posts go into the top posts field.
- `scripts/hantar/fill.mjs` fills site counts and the monitored symbol list from the newest `evidence/measured/stats-*.json`
  (`stats.mjs` now also keeps distributions, multiplier changes, 7-day usage and `/v1/tokens` symbols), chain counts from the
  newest Base Sepolia audit, post links from `config/bip.json`, and the owner's details into the generated page only (masked in
  `--json`). A box is ticked only when the engine monitors that symbol that day. It exits 1 while any field is unfilled.
- `fill.test.mjs` checks the draft against the fixture (order, required fields, radio values among the options) and shows that
  dropping a field or using a value the form lacks is caught.

## Rollback
Restore BORANG.md, fill.mjs and their tests from the commit before this one; `config/submission.json`, the fixture and the extra
stats fields can stay unused.
