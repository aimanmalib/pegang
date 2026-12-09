# 0051 Daily post window into the next morning

Date: 2026-12-09. Status: accepted.

## Context
The daily progress post task opened at 13:00 UTC and closed at 15:59 UTC on the same day. The 8 Dec post was missed inside that
three-hour window (a hand-lane session was still running) and the day was lost. The open and close times were written in the
daily job, not in config.

## Decision
- `config/bip.json postWindow` holds the window: `startUtc` "13:00", `deadline` "next-day 12:00 UTC", `notAfter` the last moment
  any posting work runs (12 Dec 21:59 UTC), `retryEachTick` true.
- `scripts/bip/daily.mjs postWindow(date, win)` turns it into `{from, until}` and `buildPost` returns it as `window`; the daily job
  copies `window.from`/`window.until` into the task and refuses to add a task without them. A malformed window throws.
- The hand lane already retries an open task on every scheduler tick until it closes; the brief now makes it read the account
  timeline before every attempt, so a post that went out but was not recorded is found and recorded, not posted twice. One
  progress post a day still holds.
- The submission post is pinned to the project profile once, as its own hand-lane task.

## Consequences
A post missed in the evening can still go out the next morning (Malaysia evening to next evening). The last day closes at
`notAfter`. `daily.test.mjs` fails when the configured window closes on the post date or is shorter than 12 hours.

Rollback: set `deadline` back to "same-day 15:59 UTC".
