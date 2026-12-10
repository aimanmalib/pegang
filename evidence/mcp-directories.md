# MCP directory listings

The Pegang MCP server (`https://pegang.sasateguh.com/mcp`, Streamable HTTP, read only, no key) is published to the official MCP Registry. Glama has not shown it yet.
This file records each directory, what was found there and when. A directory moves to "listed" only after its page has been
fetched with HTTP 200 and shows Pegang.

| Directory | State | Link | Checked UTC |
| --- | --- | --- | --- |
| Smithery | skipped: `https://www.smithery.ai/future` says "Smithery accounts and API keys" stop working on 31 October, and the only sign-up offered is for a different product, so there is no way to submit with an existing account | none | 2026-12-09 19:14 |
| Official MCP Registry | listed: `io.github.aimanmalib/pegang` version 1.0.0, status active, published 2026-12-10 00:05:56 UTC with the GitHub sign-in `aimanmalib`; the search returned HTTP 200 and contains the remote `https://pegang.sasateguh.com/mcp` | [registry search](https://registry.modelcontextprotocol.io/v0/servers?search=io.github.aimanmalib/pegang) | 2026-12-10 00:32 |
| Glama | pending sync: the "Add Server" form asked for a new Glama account, so it was not used; Glama reads the official MCP Registry, and `https://glama.ai/mcp/connectors/io.github.aimanmalib/pegang` returned HTTP 404 | none yet | 2026-12-10 00:32 |
| mcp.so | not done: the form offers a paid listing (USD 39) and no free path | none | 2026-12-09 16:40 |
| PulseMCP | not done: submissions paused | none | 2026-12-09 16:40 |

Each directory gets one attempt. A directory that asks for a new account, a phone number, payment or identity checks is skipped,
and the reason is written here.
