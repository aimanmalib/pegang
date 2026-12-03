# 0025: Stats report the notices the agent recorded; the proof notice is chosen in config

Date: 2026-12-03 · Status: accepted

## Context

`/api/stats` returned `notices: null` until the notice contract was live, so the home page said "Not live yet" next to a
count the agent had in fact been keeping since 16 Nov (every notice is stored with its document and hash, off chain).
The pre-submission plan (PH 5 #4) asks for the real count, labelled as off chain, and one concrete example of the agent
recording a change before it took effect.

## Decision

- `/api/stats` and `/v1/stats` return `notices` (every notice in the agent tables, an integer; 0 before the tables
  exist), `noticesOnchain` (posted share), `noticesSince` and `distributions`. The onchain notice count read from the
  contract is renamed `noticesOnchain` in the chain part of `/v1/stats` so that `notices` means one thing everywhere.
- The home page shows tokens, notices published off chain and distributions, each with its source note. Pass counts stay
  hidden on the home page and `/stats` while `flags.json` `mint_ui` is off.
- The agent proof notice id lives in `config/limits.json` `web.proof_notice_id` (null hides the block). The API reads the
  stored notice and returns its recording time, effective time and the lead in seconds; the page formats the lead. No
  time or duration is written in code or copy.

## Consequences

Changing the example is a config edit. A notice that is not a scheduled change with an effective time is ignored (the
block disappears rather than showing a wrong gap). Clients of `/v1/stats` that read the chain `notices` field use
`noticesOnchain`; the contract is not live yet, so no deployed client depends on the old name.

Rollback: set `web.proof_notice_id` to null; revert this commit to restore the earlier stats shape.
