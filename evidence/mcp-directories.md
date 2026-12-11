# MCP directory listings

The Pegang MCP server (`https://pegang.sasateguh.com/mcp`, Streamable HTTP, read only, no key) is published to the official MCP Registry and listed on Glama, which reads that registry.
This file records each directory, what was found there and when. A directory moves to "listed" only after its page has been
fetched with HTTP 200 and shows Pegang.

| Directory | State | Link | Checked UTC |
| --- | --- | --- | --- |
| Smithery | skipped: `https://www.smithery.ai/future` says "Smithery accounts and API keys" stop working on 31 October, and the only sign-up offered is for a different product, so there is no way to submit with an existing account | none | 2026-12-09 19:14 |
| Official MCP Registry | listed: `io.github.aimanmalib/pegang` version 1.0.0, status active, published 2026-12-10 00:05:56 UTC with the GitHub sign-in `aimanmalib`; the search returned HTTP 200 and contains the remote `https://pegang.sasateguh.com/mcp` | [registry search](https://registry.modelcontextprotocol.io/v0/servers?search=io.github.aimanmalib/pegang) | 2026-12-10 00:32 |
| Glama | listed: synced from the official MCP Registry (the "Add Server" form asked for a new Glama account, so it was not used); `https://glama.ai/mcp/connectors/io.github.aimanmalib/pegang` returned HTTP 200 with the title "Pegang - MCP Connector" (HTTP 404 at 2026-12-10 00:32) | [Glama connector page](https://glama.ai/mcp/connectors/io.github.aimanmalib/pegang) | 2026-12-10 07:20 |
| mcp.so | skipped: `https://mcp.so/submit` returned HTTP 200 and offers only a "Paid submission" with a "$69 one-time publishing fee"; the page shows no free form, issue or pull request path (it was USD 39 on 2026-12-09) | none | 2026-12-11 15:50 |
| PulseMCP | skipped: submissions were paused on 2026-12-09; on 2026-12-11 `https://www.pulsemcp.com/submit` and its server search returned HTTP 403 to a plain request, so the check stopped there (no workaround is used for a host that refuses) | none | 2026-12-11 15:50 |
| x402 Bazaar | skipped: the Bazaar is the discovery list of the Coinbase Developer Platform facilitator, and listing needs a CDP API key; the project has none and does not create accounts | none | 2026-12-11 15:50 |

Each directory gets one attempt. A directory that asks for a new account, a phone number, payment or identity checks is skipped,
and the reason is written here.
