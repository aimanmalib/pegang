# 0042 Read-only MCP server at POST /mcp

Date: 2026-12-08 · Status: accepted · Slice: JR5

## Context

Agents that speak the Model Context Protocol could not use Pegang without writing an HTTP client for `/v1` first. KP29 asks for
a public MCP server with exactly four read tools on top of the same handlers as `/v1`, counted as `mcp_calls` (KP28, ADR 0033),
with no write, sign or transaction tool.

## Decision

- Official SDK `@modelcontextprotocol/sdk` (pinned 1.32.2) with `zod` (4.6.7) for tool inputs. Streamable HTTP without
  sessions: every `POST /mcp` builds a new `McpServer` and transport, answers JSON (`enableJsonResponse`), and closes both when
  the response closes. `GET` and `DELETE /mcp` answer 405, since there is no stream to open and no session to end.
- Four tools: `wallet_units`, `token_multiplier`, `notices`, `ask`. Each tool sends the `/v1` request it names through
  `app.inject` from the caller's own socket address and proxy headers (`x-forwarded-for`, `cf-connecting-ip`,
  `cf-ipcountry`), so the answer is the `/v1` answer byte for byte, and the `/v1` minute limit, the wallet lookup limit and the
  Tanya Pegang day limits apply to the caller's own client IP. The tool result is the `/v1` JSON as text; a `/v1` status of 400
  or more becomes `isError: true` with the same body. `ask` uses the Pegang origin on the inner request because `/v1/ask` only
  answers that origin; with Tanya Pegang off it answers the `/v1` 404.
- `POST /mcp` itself is limited per client IP per minute with `limits.json api.per_ip_per_minute`, apart from the `/v1` limit.
- Tool names, titles, descriptions and argument texts live in `content/api/mcp.json`; the code reads them.
- Counting: one `mcp_calls` per `tools/call` whose `/v1` answer is below 400, from the outer request, so `x-pegang-measure` and
  excluded IPs are left out as for every other metric. `initialize` and `tools/list` count nothing. A failed call (unknown
  token, limit reached) counts nothing, the same rule as `v1_calls_program`, which only counts answered calls. The inner `/v1`
  request carries `x-pegang-client: mcp`, so it is not counted again as `v1_calls_program`. A caller who sends that header
  itself is only left out of `v1_calls_program` (an undercount, never a double count).
- Links: `skill.md` section "Use it over MCP", OpenAPI path `/mcp`, README "For agents". No listing in an outside directory, no
  package and no pull request elsewhere (KP29).

## Consequences

- A tool can never do more than its `/v1` route: nothing in the MCP code reads the database or the chain.
- Each request builds a small server object; the minute limit bounds that cost.
- Rollback: drop `mcp` from the server dependencies in `src/bin/api.ts`; `/mcp` then answers 404 and nothing else changes.
