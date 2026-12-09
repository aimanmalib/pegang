# 0045: Reply topic follows KP31 literally

Status: accepted (9 Dec 2026)

Supersedes: 0044 (only the "on topic" rule; the rest of 0044 stands)

## Context
ADR 0044 counted a post as on topic when it named any monitored symbol or used a general phrase such as "tokenized stock", "xStock" or
"stock token". Review found a picked post that only spoke of tokenized stocks in general, with no NVDAc, SNDKc, multiplier or dividend.
KP31 limits replies to posts about NVDAc, SNDKc, the multiplier or dividends of tokenized stocks.

## Decision
- `config/bip.json distribution.match.phrases` holds only `multiplier` and `dividend`.
- `distribution.match.eligibleSymbols` holds the symbols KP31 names (NVDAc, SNDKc). A symbol counts only when it is in that list and the
  engine monitors it (`symbolsFrom`, read at run time). Other monitored symbols such as AAPLc no longer make a post on topic.
- The earliest eligible symbol in the text is linked, as before.
- Tests: a general "tokenized stock" post is off topic and is not picked; an AAPLc-only post is off topic; eligible but unmonitored is off
  topic. These tests fail on the 0044 code.
- Pending items the old rule picked wrongly are removed by hand before the hand lane runs them (one item on 9 Dec).

## Rollback
Widen `eligibleSymbols` or `phrases` in config; no code change needed.
