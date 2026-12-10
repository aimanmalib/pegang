# 0064. Optional x402 payment past the free limit, on Base Sepolia

Status: accepted (J2j, 10 Dec 2026). Overrides PRD 3.2 "paid tier" as scoped by the owner's work order: payment is optional and
free access does not change.

## Context

Agents that call `/v1` or `/mcp` more than `limits.json api.per_ip_per_minute` times a minute get HTTP 429 and must wait. x402 lets
an agent pay per call instead: the server answers 402 with terms, the client signs a payment and sends the request again.

## Decision

- **Free access is unchanged.** The free minute limits on `GET /v1/*` and `POST /mcp` stay where they are and run first. A request
  inside them never reaches payment code: the x402 resource server is a subclass whose `requiresPayment` is false unless the
  limiter marked that request (`apps/api/src/x402/gate.ts`). A payment header sent inside the free limit is ignored and not charged.
- **Past the limit, 402 instead of 429** while `flags.x402` is on, with a `retry-after` header so waiting stays an option. The MCP
  minute limit moved from the route handler to an `onRequest` hook so it runs before the payment hook, like the `/v1` one.
- **Network: Base Sepolia (testnet).** The only facilitator that needs no account, `https://x402.org/facilitator`, listed
  `eip155:84532` for the `exact` scheme and not Base mainnet when its `/supported` was read on 10 Dec 2026. The CDP facilitator
  needs an account, which this project does not create. The config schema accepts `eip155:84532` and `testnet: true` only, so
  real money needs a code change and a new decision. Every text says testnet.
- **Asset and price:** test USDC (the network's default asset for `exact`), USD 0.001 per request (`limits.json x402.priceUsd`).
- **payTo** is the existing mainnet deployer address (`config/mainnet.json wallets.deployer`): receive only. No new wallet, and
  the project signs nothing.
- **Packages:** `@x402/core`, `@x402/evm`, `@x402/fastify` (and `@x402/fetch` for tests), pinned to 2.29.0, published 28 Oct 2026
  (over 14 days old) and already used in this house (Izin ADR 0022). The middleware settles only after a 2xx answer.
- **Facilitator failures** answer 502 for the paid request only: every facilitator error is wrapped as `FacilitatorResponseError`.
- **Paid MCP calls** are not hijacked, so the middleware can hold the answer and settle before sending it. Their inner `/v1`
  requests carry a per-process secret header so they are not asked to pay a second time. A forged header is refused (constant-time
  compare against a random value made at start).
- **Counting:** usage metric `x402_settled` (one per settled payment). Payers in `config/sepolia.json projectWallets` and
  measurement requests are left out. No address, IP or user agent is stored.
- The wallet lookup limit (`limits.json lookup`) is a separate, per-wallet guard on the chain reader and still answers 429.

## Consequences

- An agent past the free limit can pay with test USDC instead of waiting. No agent has to: the free API and MCP server are as before.
- Tests use a stand-in facilitator and a key made for the test (`apps/api/test/x402/x402.test.ts`). No payment from a project
  wallet is made on a public network.
- Undo: set `flags.x402` to false (back to 429 everywhere; the documents return to the 429 sentence).
