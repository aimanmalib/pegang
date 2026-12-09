# Submission form: Stocks Maxxing Season

One section for each field of the final submission form, in the order the form asks for them (form read on 9 December 2026;
labels, required fields and options are kept in `tests/fixtures/borang-medan.json`). The form is filled once, in a browser, from
the owner's own Google account, the same identity as the Apply form and X @aimanmalib_.

Every value in braces, such as `{tokens}`, is filled on the day of generation: site counts from the newest
`evidence/measured/stats-*.json` (`node scripts/measure/stats.mjs <site>`), chain counts from the newest
`evidence/measured/sepolia-audit-*.json` (`node scripts/chain/audit-sepolia.mjs`), post links from `config/bip.json`, and the
owner's legal name and Telegram handle from the owner's fact register. The owner's details go into the generated page only, never
into this file. `node scripts/hantar/fill.mjs --out <page.html>` writes the paste-ready page and exits 1 while any field still has
an unfilled value. A number that was not measured is left out, not guessed.

A section that opens with a fenced block is pasted as written, line breaks kept; otherwise the first paragraph is the value and
the rest is guidance for the person filling the form. `(empty)` means the field is left blank.

## Legal name

{legal_name}

Read from the owner's fact register when the page is generated. Never stored in the repo.

## Telegram handle

{telegram_handle}

Read from the owner's fact register when the page is generated. Never stored in the repo.

## Twitter handle

@aimanmalib_

## Project name

Pegang

## One liner

An agent for people who already hold Coinbase tokenized stocks on Base. It reads every token's multiplier and shows what a wallet holds in share-equivalent units, with the block each number came from.

## Project socials

https://x.com/aimanmalib_ · https://github.com/aimanmalib/pegang

## Builder Code

bc_odn9ipy6

## Entry type

Build New

## Primary Base track

Agentic Stock Finance

## Final Partner

Bankr

Pegang publishes a read-only Bankr skill file at pegang.sasateguh.com/bankr. Pegang is not affiliated with or endorsed by Bankr.

## Deployment status

Base Sepolia Testnet (not judged less favorably)

The contracts are on Base Sepolia only. Do not tick Live on Base Mainnet.

## Tokenized Stocks Integrated

```
{stocks_ticked}
Other: all {tokens} Coinbase tokenized stocks that Pegang reads on Base
```

Tick each box on the first line; the boxes are the form's options that the engine monitored on the day. The form spells one
symbol SPXCc; Coinbase lists it as SPCXc, so that box is ticked only when SPCXc is in the monitored list. Type the second line,
without "Other:", into the Other box.

## Contract addresses on Base

Base Sepolia (testnet): PegangAgent 0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7 · PegangPass 0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C (both verified on Sourcify). Not deployed on Base mainnet.

## Project token and pool

N/A

Pegang has no token and no pool.

## Token launch date

(empty)

Optional field. Pegang has no token.

## Project Details

```
(i) People who already hold Coinbase tokenized stocks on Base. GeckoTerminal counted 18,962 wallets holding NVDAc on 8 December. A distribution does not send cash to these wallets. The token's multiplier goes up instead, so each token stands for a little more of a share. On 1 October the NVDAc multiplier went from 1 to 1.000538. The balance a wallet shows did not change, so nothing told the holder. The pool price can also drift from the reference price, and a balance does not show that gap either.

(ii) It is built for holders, not traders. Pegang never trades, holds no funds and gives no advice. Every figure names the block, contract or feed it came from. The agent reads all {tokens} tokens every five minutes, so it sees scheduled changes before they apply: on 19 November it recorded the SNDKc multiplier going from 1 to 8, 7 hours 4 minutes before the change took effect. Other agents get the same data through a read-only API, an MCP server with four tools and a skill file.

(iii) Everything was built during the Quest, by me alone. 15 Nov: first commit, the chain reader, wallet and token pages, two contracts with their tests. 16 Nov: site public, notice agent, read API, weekly report. 19 Nov: Ask Pegang live. 3 Dec: Bankr skill file. 7 Dec: PegangAgent and PegangPass on Base Sepolia, verified on Sourcify. 8 Dec: free Holder Pass and follows through a relayer that pays the gas, the agent's first notice on chain, and the MCP server.

(iv) Pegang reads the Coinbase tokenized stock contracts on Base mainnet through public RPC: balances, multipliers and scheduled multiplier updates for {tokens} tokens, with the token list from Coinbase and pool prices from GeckoTerminal. It turns token units into share-equivalent units, ties each multiplier step to a distribution, and compares the pool price with the reference price. A holder can take a free, non-transferable Holder Pass or follow a token: Pegang checks the balance on Base mainnet and a relayer writes it to our contracts on Base Sepolia, so the holder pays no gas. Every transaction carries Builder Code bc_odn9ipy6.
```

Add a dated sentence to (iii) only for a feature that is live on the day of submission.

## Core metrics and analytics source

```
Campaign period: 15 Nov to 12 Dec 2026. Pegang does not trade and has no token, so there is no trading volume and there are no token holders.
- Agent: {tokens} tokens read every 5 minutes. {notices} notices published since 16 Nov, covering {distributions} distributions and {ratio_changes} multiplier changes. Notices written on chain so far (Base Sepolia): {agent_notices}.
- On chain (Base Sepolia testnet, contracts since 7 Dec, counted on {audit_date} at block {audit_block}): wallets with a pass or a follow: {distinct_users}; Holder Passes: {passes}; follows: {followers}. Project wallets are left out and listed on the stats page.
- Off chain, last 7 days, counted without storing any address: wallet lookups: {lookups_7d}; API calls from programs: {api_7d}; MCP calls: {mcp_7d}. Our own checks are left out.
Sources: https://pegang.sasateguh.com/stats · https://pegang.sasateguh.com/v1/stats · https://base-sepolia.blockscout.com/address/0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7 · https://base-sepolia.blockscout.com/address/0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C
```

Agent notices are the agent's own work and are never added to the wallet counts.

## Live product URL

https://pegang.sasateguh.com

## GitHub repo or technical docs

https://github.com/aimanmalib/pegang

The repository opens to the public through the submission gate before the form is sent. If it is still private at that moment,
paste https://pegang.sasateguh.com/docs instead.

## X submission post URL

{submission_post_url}

The owner's X post with the demo video attached and the @buildonbase tag (text in the last section of this file).

## Top 3 Build in Public progress posts

{top_posts}

The newest sent progress posts from `config/bip.json`, one per line, newest first. The submission post is not one of them.

## Support needed

Getting in front of people who already hold tokenized stocks. A spot in the Base App, or an intro to wallet teams who could show share-equivalent units next to the token balance. Also a review of our two contracts before they move to Base mainnet.

## Contact details consent

Yes

## Official Rules read

Yes

## Conditions accepted

Yes, I have read and accept the above conditions

The form still prints 11:59pm EST; the deadline we hold is 12 December 2026 23:59 UTC.

## Submission post

```
Pegang is for people who already hold tokenized stocks on Base.

On 1 Oct a distribution raised the NVDAc multiplier to 1.000538. Balances did not change. Pegang reads 236 tokens every 5 min and says what changed.

@buildonbase #StocksMaxxing pegang.sasateguh.com
```

Not a form field: the text of the submission post, posted once from the owner's X account with the demo video v3 file attached (not
a link). The multiplier is the 1 October change on `/api/t/NVDAc` and the token count is `tokensMonitored` on `/api/stats`, both
read on 9 December 2026.
