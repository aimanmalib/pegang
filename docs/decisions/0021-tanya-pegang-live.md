# 0021: Tanya Pegang goes live on a different gateway model, with answer punctuation and a runtime key

Status: accepted (2026-11-19, P4a2)

## Context
ADR 0016 keeps `flags.ask` off until `scripts/ask/eval.mjs` passes the 40-question set and the whole held-out set on a local
instance. The gateway key arrived on 19 Nov. The configured model `ag/gemini-3.8-flash` was listed by the gateway but every call
returned 503 with an upstream 403 (the same for the other `ag/` models tried); two other providers answered "credits exhausted".
`rv/deepseek-ai/DeepSeek-V4.1-Flash` answered with tool calls. Its first answers used long dashes and Markdown backticks, which the
site's text rules do not use.

## Decision
- `limits.json ask.model` is `rv/deepseek-ai/DeepSeek-V4.1-Flash`. The full run on this model passed 40/40 and held-out 18/18
  (`evidence/ask-eval.md`, every held-out answer the model wrote copied in full). Changing the model again means running the same
  evaluation again before the change is deployed.
- `limits.json ask.answer_replace` holds (from, to) pairs applied to the model's final text before the forbidden-phrase and
  answer guards: long dashes become commas, backticks are dropped. Pairs live in config so wording rules change without code.
- `/ask` (EN and BM) sends the UI `lang`; the nav link and the page are shown only when `/api/meta` reports `ask`, which is true only
  when the flag is on and the gateway is configured. `POST /v1/ask` is documented in `content/api/openapi.json`.
- `deploy/deploy.sh` reads only `PEGANG_LLM_BASE_URL` and `PEGANG_LLM_API_KEY` from the file named by `PEGANG_SECRETS` in
  `deploy/hos.env` and passes them to `pegang-api` through compose at run time. They are not in the image, the repository or the log.
- `e2e/ask_flow.py` checks the page in Chromium 1440, WebKit iPhone 13 and WebKit 320 with real answers.

## Consequences
- The regex guard stays an early filter only (ADR 0016); the safety evidence is the held-out run on the model that is deployed.
- Rollback: set `flags.ask` to false and deploy, or remove the two variables from the secrets file; the page then says the helper is
  not open and the nav link disappears. The owner kill switch also turns `ask` off.
