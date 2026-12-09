# Submission form draft: Stocks Maxxing Season

Draft for the Stocks Maxxing Season submission form and the submission post on X, both made from the owner's own accounts
(X @aimanmalib_ and the owner's Google account), with the same identity used throughout the Quest.

The form link was not published when this draft was written. The fields below follow the text in the event page:
"Submit your project ID, Builder Code, live product, demo, posts and traction data". Check them against the real form on the day.

Every value in braces, such as `{tokens}`, is filled from numbers measured on the day of submission: `docs/MEASURED.md`,
`evidence/measured/` and the latest Base Sepolia audit. `node scripts/hantar/fill.mjs` fills them and writes the paste-ready
page. A value that cannot be measured that day is left out, not guessed.

**Use version S** for Traction and Limitations: on 8 December 2026 the contracts run on Base Sepolia (testnet) only. Version A
applies only if the contracts are on Base mainnet before submission; version B only if no contract is live at all.

## Submission post

```
Pegang is for people who already hold tokenized stocks on Base.

On 1 Oct a distribution raised the NVDAc multiplier to 1.000538. Balances did not change. Pegang reads 236 tokens every 5 min and says what changed.

@buildonbase #StocksMaxxing pegang.sasateguh.com
```

Posted once from the owner's X account on 9 December 2026 with the demo video v3 file attached (not a link). The multiplier is the
1 October change on `/api/t/NVDAc` and the token count is `tokensMonitored` on `/api/stats`, both read on 9 December 2026. This post
is the submission post, separate from the daily progress posts.

## Project name

Pegang

## Track

Agentic Stock Finance

## Entry type

Build New

## Token

No

## Project ID

None issued. The Apply form was sent on 7 Dec 2026 and its confirmation page said "Application received." without an ID; no
confirmation email arrived.

## Builder Code

bc_odn9ipy6

## Live product

https://pegang.sasateguh.com

## Demo

{demo_post_url}

The owner's own X post with the demo video and the @buildonbase tag.

Video link for a field that asks for a URL: https://www.loom.com/share/b29108c8944145f8b9145eb8af8e6af2 (the same 115.6 second demo
v3 file, public link, checked without signing in on 8 December 2026).

## Posts

{post_urls}

The owner's dated progress posts on X, one link per line, in date order. Only posts the owner actually sent.

## One or two sentences

Pegang is an agent for people who already hold Coinbase tokenized stocks on Base. It watches {tokens} tokens every five minutes
and tells holders what their tokens represent and when that changes.

## What was built during the Quest Period

All of it. The first commit is dated 15 November 2026 and the site went public on 16 November 2026. Nothing existed before the
Quest. Built since then: the indexer that reads balances and multipliers from Base, the notice agent, the wallet and token pages,
the weekly report, Tanya Pegang, the public API with a skill file, and two contracts (PegangAgent and PegangPass) with their tests.

## Traction, version A (use when the contracts are on Base mainnet)

Contracts on Base mainnet since {contracts_date}: PegangAgent {agent_address}, PegangPass {pass_address}, source verified on
Sourcify. {pass_holders} Holder Passes issued to wallets that held a tokenized stock at that block. {onchain_notices} notices
recorded on chain by the agent. {receipts} dividend receipts collected. Every transaction carries Builder Code bc_odn9ipy6.
Project wallets are excluded from every count. Live numbers: pegang.sasateguh.com/stats

## Traction, version B (use when the contracts are not on Base mainnet)

No onchain traction yet. The two contracts are not deployed, so there are no passes, notices or receipts on chain, and no
transaction carries Builder Code bc_odn9ipy6. Off chain, the agent has run since 16 November 2026: {tokens} tokens watched every
5 minutes, {ratio_changes} multiplier changes on record, {notices} notices published. I do not count visitors and I do not
generate usage.

## Traction, version S (use when only the Base Sepolia testnet contracts are live)

Not on Base mainnet. On Base Sepolia (testnet) since 7 December 2026: PegangAgent mirror 0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7,
PegangPass mirror 0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C, both a runtime exact match on Sourcify. Wallets sign in, Pegang
checks their tokenized stock balances on Base mainnet, and the relayer sends the pass or follow, so the wallet pays no gas. Every
transaction carries Builder Code bc_odn9ipy6; the Base Dashboard shows mainnet Builder Code activity only. On {audit_date} at
block {audit_block}: distinct wallets with a pass or follow: {distinct_users}; agent notices: {agent_notices} (agent work,
not users). Project wallets are excluded and listed on pegang.sasateguh.com/stats. Recount: node scripts/chain/audit-sepolia.mjs

## Limitations, version A

The contracts are not audited. Tanya Pegang uses a language model and its filter catches known wordings only. Data comes from
public RPC endpoints and GeckoTerminal; when they refuse requests, figures are marked stale. Notices on chain are capped per day,
so on a busy day some wait in a queue.

## Limitations, version B

Half of the product waits for the contracts: the Holder Pass, personal briefings and dividend receipts are built and tested but
not live. Tanya Pegang uses a language model and its filter catches known wordings only. Data comes from public RPC endpoints and
GeckoTerminal; when they refuse requests, figures are marked stale. The contracts are not audited.

## Limitations, version S

The contracts run on Base Sepolia (testnet) only, so passes, follows and notices there carry no value; Base mainnet is read for
balances and multipliers. The contracts are not audited. Tanya Pegang uses a language model and its filter catches known wordings
only. Data comes from public RPC endpoints and GeckoTerminal; when they refuse requests, figures are marked stale.
