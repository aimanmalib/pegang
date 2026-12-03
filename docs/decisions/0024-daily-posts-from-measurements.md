# 0024: Daily posts are filled from measurements taken that day

Status: accepted, 2026-12-03

## Context

The event now closes on 2026-12-12 23:59 UTC and the owner posts once a day until then. A post that quotes a number from an
earlier day is wrong by the time it is posted, and a held number is better than a stale one.

## Decision

- `config/bip.json` v2 is keyed by date (Malaysia time) and counts days from the first commit (`firstDay`). Post numbers keep the
  files that already exist: 11 is the sent Day 19 post, so the new dated posts are 4 to 10 and 12 to 13, and 14 to 15 are posts that
  only exist once their feature flag is on (on-chain notices, Holder Pass).
- A post template in `docs/bip/` names every number as a `{placeholder}`. Each placeholder has a `measures` entry saying where it is
  read: `/api/stats`, `/api/t/<symbol>`, `/feed.json` on the live service, or the GeckoTerminal holder count. Historical figures
  (the CAKEc change date and its multiplier) are also read from the live token record, not typed.
- `scripts/bip/daily.mjs` measures, fills and checks: length with each link counted as 23 characters, the two required tags, the
  forbidden phrases in `config/limits.json`, claim patterns ("first to", "the only"), known stale numbers, measurements older than
  `measureMaxAgeHours`, and any placeholder left unfilled. Any failure holds the post for that day; there is no fallback text.
- Figures the service cannot measure on the day (test counts, a lookup p95, minutes between a change and its notice, a past test
  question count) were left out of the templates rather than typed in.
- The owner page shows the filled post for the day at the top and never lists a template that still has placeholders.
- A host-only daily job (not tracked) runs the generator, the publication check, one real phone capture of the post's page, and
  writes the owner page. It never posts anything: the owner posts from their own account.

## Undo

Set the posts back to plain text blocks without placeholders; the owner page lists them as before and `daily.mjs` is not needed.
