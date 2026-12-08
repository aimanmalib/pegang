# MCP server, live check (JR5)

Date: 2026-12-08 07:22 UTC · deploy tag `ab3ab0c-202612080715` · every request sent `x-pegang-measure: 1` (not counted).

```
$ initialize
{"result":{"protocolVersion":"2025-06-18","capabilities":{"tools":{"listChanged":true}},"serverInfo":{"name":"pegang","version":"1.0.0"},"instructions":"Pegang reads Coinbase tokenized stocks on Base (chain id 8453) for wallets that already hold them. Every figure carries the block or time it was read at. Information only: no rights in any company, no monetary value, not advice. Pegang does not trade or hold funds, and these tools only read."},"jsonrpc":"2.0","id":1}
$ tools/list (names)
[('wallet_units', True), ('token_multiplier', True), ('notices', True), ('ask', True)]
$ tools/call token_multiplier NVDAc (first 300 chars)
{"result":{"content":[{"type":"text","text":"{\"address\":\"0xb20000000000000000000078ee7ce2fe4908108c\",\"symbol\":\"NVDAc\",\"multiplier\":\"1000537939576369481\",\"readBlock\":\"67619168\",\"readAt\":\"2026-12-08T07:16:49.197Z\",\"pending\":null,\"changes\":[{\"block\":\"52041960\",\"timestamp\":
$ GET /mcp
405
notices since=165: MCP == /v1 (1749 bytes)
usage.today {'wallet_lookups': 0, 'v1_calls_program': 0, 'skill_fetches': 0, 'mcp_calls': 0}
```

Browser check after the deploy: `e2e/web_shots.py` on https://pegang.sasateguh.com, Chromium 1440, WebKit iPhone 13 and WebKit 320, EN and BM: `failures: []`, 52 screenshots. `meta-awam https://pegang.sasateguh.com/`: LULUS.
