# 0010 Pass flow, share card and chain stats

Status: accepted (P2c)

## Context

PRD 4.8 and 4.9 define `/pass`, `/p/<address>`, the share card and `/stats` chain numbers. Some details are left open.

## Decisions

- **Wallet layer.** `@wagmi/core` plus `@wagmi/connectors` (`coinbaseWallet`), without the React hooks package. EIP-6963
  discovery is wagmi's `multiInjectedProviderDiscovery`. The pass page is a lazy chunk, so read-only pages do not load wallet
  code. Only the Coinbase Wallet SDK optional peer is installed (no WalletConnect: it needs an account, PRD 4.12).
- **Builder code.** The API turns `config/mainnet.json` `builderCode.code` into an ERC-8021 data suffix (`ox/erc8021`) and
  serves it at `/api/pass/config`. `writeContract` appends it to calldata, which also reaches smart wallets that send through
  `eth_sendTransaction`. The browser test checks that the mined transaction input ends with the suffix.
- **Reads on the server.** Eligibility (listed and balance above zero), the pass view and chain counts are read by the API from
  the contracts at a stated block, cached for `limits.json` `pass.cache_s`. A wallet without a pass is never cached, and the
  eligibility read always goes to the chain and refreshes the cache, so a fresh mint shows at once.
- **"Dividend events held"** on the card and pass page counts distribution-type multiplier changes on the pass's club tokens
  since the pass was issued (the contract checked a balance above zero at mint). It needs no archive balance reads.
- **Amounts.** Not shown anywhere on `/p` or the card. The owner switch to show amounts needs a signed-in session and arrives
  with P3b.
- **Card.** satori with `@fontsource` WOFF files and `@resvg/resvg-js`. Colours come from `limits.json`
  `pass.card_palette`, kept equal to `tokens.css` by a test. The guilloche is drawn as an SVG data URI; no other image.
- **Contracts not live.** `config/mainnet.json` `pegang.agent`/`pass` stay empty until the mainnet deploy; every pass route
  then answers "not live" and `/pass` says so. `flags.json` `mint_ui` stays off in production until P2d.
- **Internal wallets.** `config/mainnet.json` `internalWallets` names the deployer and attester; their passes and club
  memberships are subtracted from `/v1/stats` and the response lists them.
- **Value ranges on /stats** (PRD 4.8) need the list of pass holders from logs; they come with the club pages in P3d.
- **Local chain.** The preview server reads `scripts/anvil-local.sh` output when `PEGANG_ANVIL_JSON` and `PEGANG_ANVIL_RPC`
  are set, turns `mint_ui` on and reads mock token symbols from the chain. `e2e/pass_flow.py` drives a mock EIP-1193 wallet
  whose calls go to anvil.

## Rollback

Set `mint_ui` to false (already the production value) and leave `pegang` addresses empty; the read-only pages are unchanged.
