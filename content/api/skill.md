# Pegang skill

{{disclaimer}}

Pegang reads Coinbase tokenized stocks on Base (chain id {{chainId}}) for wallets that already hold them. It shows positions in
share-equivalent units, the units added by distributions through the token multiplier, and the gap between the pool price and the
reference price. Every figure carries the block or time it was read at. Pegang does not trade, hold funds, or give advice.

Base URL: {{publicUrl}}. Full API description: {{publicUrl}}/openapi.json (human version: {{publicUrl}}/docs).
GET routes are open to any origin, limited to {{perMinute}} requests per minute per client IP. {{overLimit}}

## Read a position

```
GET {{publicUrl}}/v1/wallet/<address>
```

For each token the wallet holds: `raw` (balance, 8 decimals), `units` (share-equivalent units = raw x multiplier / 1e18),
`dividendUnits` (units added by distributions while the wallet held the token, from archive balances at block_i - 1), the pool price
and the block. `pendingTokens` counts monitored tokens whose history is not read yet; those are not counted.
When every public RPC host fails, the answer is the last good read of that wallet with `stale: true`, `asOfBlock` and `asOf`;
with no recent read it is HTTP 503 with a `retry-after` header (seconds).

Token data: `GET /v1/tokens`, `GET /v1/token/<symbol|address>`, `GET /v1/multiplier/<symbol>` (current multiplier, a scheduled
change if any, every recorded change with its block and whether the log confirmed it). Example symbols: NVDAc, AAPLc, TSLAc.

## Use it over MCP

The same reads are a read-only MCP server (Streamable HTTP, no sessions): `POST {{publicUrl}}/mcp`. Four tools, each answering
exactly what its route answers, under the same limits: `wallet_units` (`GET /v1/wallet/<address>`), `token_multiplier`
(`GET /v1/multiplier/<symbol>`), `notices` (`GET /v1/notices?since=<id>`) and `ask` (`POST /v1/ask`, one factual question, limited
per IP per UTC day). No tool writes, signs or sends a transaction.

```
{ "mcpServers": { "pegang": { "type": "http", "url": "{{publicUrl}}/mcp" } } }
```

## Follow notices

The Pegang agent writes a notice for every multiplier change it sees. Subscribe in one of four ways:

- JSON Feed: {{publicUrl}}/feed.json (RSS: {{publicUrl}}/feed.xml)
- One wallet only: {{publicUrl}}/w/<address>/feed.json (RSS: {{publicUrl}}/w/<address>/feed.xml) lists notices for the tokens
  that wallet holds on Base or follows on Base Sepolia (testnet), computed on each request; Pegang does not store the address
- Poll `GET {{publicUrl}}/v1/notices?since=<id>` and pass the returned `next` as `since` on the next call
- Read the `Notice` events of the PegangAgent contract

Each notice document is at `{{publicUrl}}/n/<id>.json`. `keccak256` of its exact bytes equals the `dataHash` posted on chain.

## Take a Holder Pass from an agent wallet

The Holder Pass is free and cannot be transferred. The contract checks the wallet balance itself; a wallet that holds none of
the tokens it names cannot mint. No value is sent with any call.

Contracts on Base:

- PegangPass: {{pass}}
- PegangAgent: {{agent}}

Short ABI:

```
function mint(address[] tokens) returns (uint256)
function join(address[] tokens)
function leave(address token)
function passOf(address holder) view returns (uint256)
function clubsOf(address holder) view returns (address[])
function collect(address token, uint256 updateBlock, uint256 shareDeltaE18, uint64 deadline, bytes sig)
```

Builder code: every Pegang transaction carries the Base builder code `{{builderCode}}` as an ERC-8021 data suffix. Append these
bytes to the calldata of `mint`, `join`, `leave` and `collect`:

```
{{builderSuffix}}
```

Wallets with ERC-5792 can pass the same bytes through the `dataSuffix` capability instead.

Dividend receipts (`collect`) need an EIP-712 voucher from `POST /v1/receipt`, which only answers a signed-in wallet session on the
Pegang site itself.
