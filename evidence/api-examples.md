# Public read API: curl examples (P3d)

Measured 2026-11-16T10:46Z against the live deploy f8e8fcd-202611161043. Bodies trimmed with jq. Routes and shapes: /openapi.json, ADR 0014.

```
$ curl -s -D - -o /dev/null https://pegang.sasateguh.com/v1/tokens | grep -iE '^(HTTP|access-control|content-type)'
HTTP/2 200 
content-type: application/json; charset=utf-8
access-control-allow-origin: *

```

```
$ curl -s https://pegang.sasateguh.com/v1/tokens | jq 'length, (.[0] | {symbol, multiplier, readBlock, distributions})'
72
{
  "symbol": "AAOIc",
  "multiplier": "1000000000000000000",
  "readBlock": "58177879",
  "distributions": 0
}

```

```
$ curl -s https://pegang.sasateguh.com/v1/token/NVDAc | jq '{symbol, address, multiplier, readBlock, changes: (.changes | length)}'
{
  "symbol": "NVDAc",
  "address": "0xb20000000000000000000078ee7ce2fe4908108c",
  "multiplier": "1000537939576369481",
  "readBlock": "58177879",
  "changes": 1
}

```

```
$ curl -s https://pegang.sasateguh.com/v1/multiplier/NVDAc | jq '{symbol, multiplier, readBlock, pending, last: .changes[-1]}'
{
  "symbol": "NVDAc",
  "multiplier": "1000537939576369481",
  "readBlock": "58177879",
  "pending": null,
  "last": {
    "block": "52041960",
    "timestamp": 1790873267,
    "before": "1000000000000000000",
    "after": "1000537939576369481",
    "kind": "distribution",
    "logVerified": true
  }
}

```

```
$ curl -s 'https://pegang.sasateguh.com/v1/notices?since=0' | jq '{since, next, count: (.notices | length)}'
{
  "since": 0,
  "next": 0,
  "count": 0
}

```

```
$ curl -s https://pegang.sasateguh.com/v1/stats
{"live":false}
```

```
$ curl -s https://pegang.sasateguh.com/v1/wallet/0x0000000000000000000000000000000000000001 | jq '{wallet, block, tokens: (.tokens | length), pendingTokens}'
{
  "wallet": "0x0000000000000000000000000000000000000001",
  "block": "58177998",
  "tokens": 0,
  "pendingTokens": 0
}

```

```
$ curl -s https://pegang.sasateguh.com/openapi.json | jq '{servers, rate: .["x-rate-limit"], paths: (.paths | keys)}'
{
  "servers": [
    {
      "url": "https://pegang.sasateguh.com"
    }
  ],
  "rate": {
    "per_ip_per_minute": 60
  },
  "paths": [
    "/v1/multiplier/{symbol}",
    "/v1/notices",
    "/v1/receipt",
    "/v1/stats",
    "/v1/token/{id}",
    "/v1/tokens",
    "/v1/wallet/{address}"
  ]
}

```

```
$ curl -s -D - -o /dev/null https://pegang.sasateguh.com/skill.md | grep -iE '^(HTTP|content-type)'
HTTP/2 200 
content-type: text/markdown; charset=utf-8

```

```
$ curl -s https://pegang.sasateguh.com/skill.md | sed -n 1,4p
# Pegang skill

Pegang is an independent information tool. It is not affiliated with or endorsed by Coinbase, Base, or any company whose stock is referenced. A Holder Pass shows that a wallet held a token when the pass was issued. It gives no rights in any company and has no monetary value. Pegang does not trade, hold funds, or give investment advice. Coinbase tokenized stocks are available only to persons in eligible jurisdictions outside the United States.


```
