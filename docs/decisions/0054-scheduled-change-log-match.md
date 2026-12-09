# 0054 Match a scheduled multiplier change to the log that announced it

Date: 2026-12-09

## Context
The engine checked each multiplier change against `eth_getLogs` (topic `UIMultiplierUpdated`) in the change block only.
A scheduled change is different: the issuer's transaction sets `newUIMultiplier` and `effectiveAt` and emits the log,
and the multiplier switches later, at the first block whose timestamp reaches `effectiveAt`, with no transaction and no
log. SNDKc 1 -> 8 is such a change: announced at block 59,674,150 (log data: old 1e18, new 8e18, effectiveAt
1795150800), in effect at block 59,802,122. `/t/SNDKc` therefore said "No matching log found yet".

## Decision
- `matchMultiplierLog` (`apps/api/src/engine/history.ts`): a log in the change block still matches (immediate changes such
  as NVDAc). Otherwise, when the contract one block earlier already held `newUIMultiplier` = the new value and
  `effectiveAt` <= the change timestamp, bisect archive reads of those two getters back at most
  `limits.json engine.announce_lookback_blocks` blocks for the first block holding that schedule, then require a
  `UIMultiplierUpdated` log in that block whose data carries the same new multiplier and `effectiveAt`. About 19 archive
  reads and 2 log queries per scheduled change, no wide log scans (K6 bisection, ADR 0031 hosts).
- The match goes into a new side table `change_log_match (address, block, announced_block)`; `multiplier_changes` keeps
  its seven-column layout, so the previous image (positional inserts) still runs after a rollback. A change with no match
  row was stored before this decision: each multiplier poll rechecks at most `engine.log_recheck_per_cycle` unverified
  ones once and writes their match row (announced_block null when nothing matched). eth_getLogs goes to the logs host and then the archive hosts:
  the logs host answers HTTP 403 "archive requests require a personal token" for old blocks (GOOGLc 51,310,619, measured
  9 Dec 2026) and the queue then rests it, which in the first deploy also refused SNDKc in the same poll. A read that
  every host refuses leaves that row due for a later poll and does not stop the multiplier poll. The three match rows the
  first deploy (15e873e) wrote after such refusals were deleted from the live database once, so the rows are searched again.
- The token page shows the result under the change block: the matched line plus "announced at block N" for a scheduled
  change, or "Multiplier read on block N; announcement log not yet matched". `/api/t`, `/v1` and `openapi.json` carry
  `announcedBlock`.
- Tanya Pegang `token_events` gives each change one plain sentence (`check`) from the same i18n lines instead of the
  engine fields, so answers cannot repeat internal names.

## Rollback
Revert the commit or `deploy/deploy.sh --rollback`. The side table stays and the previous code ignores it; rows this
code verified keep `log_verified = 1`, which the previous code shows as matched.
