# 0014 Public read API: /v1 routes, OpenAPI file, skill.md, /docs

Status: accepted (P3d, 2026-11-16)

## Context
PRD 4.7 lists the read routes (`/v1/tokens`, `/v1/token/<symbol|address>`, `/v1/multiplier/<symbol>`, `/v1/wallet/<address>`,
`/v1/notices?since=<id>`, `/v1/stats`), `/openapi.json`, `/docs`, open CORS for GET, 60 requests per minute per IP, and an
English `/skill.md` for agents. It does not say where the OpenAPI text and the skill text live, how `since` pages, how the
per-IP limit relates to the wallet lookup limit, or how the description is kept equal to the server.

## Decision
- One module `apps/api/src/v1/`. An `onRequest` hook on GET/HEAD `/v1/*` sets `access-control-allow-origin: *` and applies
  `limits.json api.per_ip_per_minute` per client IP (the same trusted-proxy resolver as the pages). It also covers
  `/v1/wallet` and `/v1/stats`, which reuse the existing handlers. `/v1/wallet` keeps its own lookup limit on top.
  `POST /v1/receipt` gets no CORS header (same origin only, ADR 0013).
- `/v1/token/<id>` and `/v1/multiplier/<id>` accept a symbol or a 0x address, case-insensitive. `/v1/multiplier` is the
  multiplier part of the token detail.
- `/v1/notices?since=<id>` returns notices with id greater than `since`, oldest first, at most `api.notices_max`, and
  `next` (the last id, or `since` when empty), so a poller passes `next` back. `since` must be digits (400 otherwise).
- The OpenAPI 3.1 document is a file, `content/api/openapi.json`; the server fills `servers` with `web.public_url` and
  `x-rate-limit` with the configured limit. `content/api/skill.md` is a template with `{{slot}}` values (public URL, chain
  id, limit, contract addresses or the `apiDocs.notDeployed` text, builder code and its ERC-8021 suffix, the fixed
  disclaimer from `config/i18n/en.json`). An unknown slot throws at start. The image copies `content/`.
- Contract test (`apps/api/test/v1/api.test.ts`): every GET path in the OpenAPI file is called with its documented
  example and the answer must match the documented schema (required keys, types, enums, `$ref`, `allOf`); every `/v1`
  route the server registers must be in the file. A response that drops a documented field turns the test red.
- `/docs` is a page in the web app that reads `/openapi.json` and shows each route with its text from
  `config/i18n` (`apiDocs.ops.<operationId>`), so the route list follows the file and the text follows the language.
- `content/api` joins the forbidden-phrase scan.

## Not in this slice
The club page `/c/<symbol>` needs the pass contract for size and members; it is the next slice (P3d2). MCP (`/mcp`, S2)
waits for time before 25 Nov.

## Rollback
Remove the `v1` option from `buildServer` in `bin/api.ts` and `web/preview.ts`: the `/v1/*` catch-all answers 404 again,
`/v1/stats` and `POST /v1/receipt` keep working as before, `/openapi.json` and `/skill.md` fall through to the web app.
