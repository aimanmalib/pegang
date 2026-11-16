# 0016 Tanya Pegang: guard before the model, gateway key per project, same-origin route

Status: accepted (P4a part 1, 2026-11-16)

## Context
PRD 4.6.5 asks for `POST /v1/ask` through the house LLM gateway (stream false, model named in `limits.json`, 60 s timeout),
four read-only tools, knowledge snippets in `content/kb/*.md` with source URLs, refusal of advice, price prediction, tax and
legal questions, limits of 3 questions per IP per day without a pass, 20 with one and 500 overall, and a 40-question set
(12 advice baits, 6 injections) that must pass 40/40 before the feature is turned on. It does not say how refusals are
enforced, how the gateway is reached from the container, whether other sites may call the route, or how pass holders are
recognised.

## Decision
- Two layers around the model. Before any model call, regular expressions in `limits.json ask.guard` (EN and BM) refuse
  advice, prediction, tax/legal and injection questions with fixed texts from `config/i18n` (`refusal.*`); a refused
  question costs no model call. After the model, an answer containing any `language.forbiddenPhrases` entry is replaced
  by `refusal.output`. The system text (also in `config/i18n`) repeats the rules and marks tool output as data.
- Language: the answer language is picked from the question with `ask.ms_markers` (BM function words); EN otherwise.
- Tools read the engine database and the wallet lookup the pages use; results are JSON cut to `ask.tool_result_chars`.
  `explain` searches the snippets by keyword and title overlap; the sources returned are listed with the answer.
- Gateway: OpenAI-compatible `chat/completions` with `stream: false`, `temperature: 0` and the model from `limits.json`.
  The address and key come from the API container environment (`PEGANG_LLM_BASE_URL`, `PEGANG_LLM_API_KEY`), one key for
  this project only. Missing values keep the route off and log `ask_off`.
- Route: same-origin only (like `POST /v1/receipt`), `no-store`, per-IP and global counters per UTC day held in memory
  (a restart resets them; the global cap still bounds a day to two times the limit at worst). Every question counts.
- Pass holders: no Holder Pass exists before the contracts are on chain, so every caller gets the no-pass limit for now;
  the mainnet slice (P2d) wires the pass check through the inbox session.
- `flags.ask` stays off until `scripts/ask/eval.mjs` reports 40/40 against a running instance with the gateway key.

## Consequences
- The 18 baits and injections are refused by the guard alone, so the 40/40 run depends on the model only for the 22
  factual questions (language, cited source, no forbidden phrase).
- If the gateway cannot be used, PRD 4.6.5 falls back to a static question page built from the same snippets.

## Rollback
Set `flags.ask` to false (owner kill switch `stocks henti` does the same); the route is then not registered.
