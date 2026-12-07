# 0032: Ten free questions a day for Tanya Pegang

Status: accepted (2026-12-07, JR2)
Supersedes: the "3 questions per IP per day without a pass" figure in ADR 0016. The pass limit (20) and the overall day cap (500)
are unchanged.

## Context
A judge trying Tanya Pegang without a Holder Pass hit the daily limit after three questions, before seeing the refusals, the
cited sources and the tool calls that make the helper useful. Three was chosen before the helper was measured; the overall day
cap is what bounds model spend.

## Decision
`config/limits.json ask.per_ip_day_no_pass` is 10. `global_day` stays 500, so the worst-case daily model spend is unchanged.
The route still counts per IP per UTC day and answers 429 `{ "error": "limited" }`; the page shows `askPage.limited` from the
language files.

## Consequences
- `apps/api/test/ask/ask.test.ts` locks the boundary (questions 1 to 10 answer 200, the 11th answers 429), the language key in
  EN and MS, and that the overall cap still refuses once spent.
- Back out by setting the value in `config/limits.json`; no code change is needed.
