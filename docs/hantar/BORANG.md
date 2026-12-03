# Submission form draft: Stocks Maxxing Season

Draft for the Stocks Maxxing Season submission form. The owner opens the form, pastes each field by hand and presses Submit.
Nobody fills or sends the form on the owner's behalf (official rules section 5: entries made through automated means are void).

The form link was not published when this draft was written. The fields below follow the text in the event page:
"Submit your project ID, Builder Code, live product, demo, posts and traction data". Check them against the real form on the day.

Every value in braces, such as `{tokens}`, is filled on the morning of submission from numbers measured that day and written to
`docs/MEASURED.md`. Names match the measures in `config/bip.json`. A value that cannot be measured that day is left out, not guessed.
Use exactly one traction version: A when the contracts are on Base mainnet, B when they are not.

## Project name

Pegang

## Track

Agentic Stock Finance

## Entry type

Build New

## Token

No

## Project ID

{project_id}

## Builder Code

bc_odn9ipy6

## Live product

https://pegang.sasateguh.com

## Demo

{demo_post_url}

The owner's own X post with the demo video and the @buildonbase tag.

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

## Limitations, version A

The contracts are not audited. Tanya Pegang uses a language model and its filter catches known wordings only. Data comes from
public RPC endpoints and GeckoTerminal; when they refuse requests, figures are marked stale. Notices on chain are capped per day,
so on a busy day some wait in a queue.

## Limitations, version B

Half of the product waits for the contracts: the Holder Pass, personal briefings and dividend receipts are built and tested but
not live. Tanya Pegang uses a language model and its filter catches known wordings only. Data comes from public RPC endpoints and
GeckoTerminal; when they refuse requests, figures are marked stale. The contracts are not audited.

## AI disclosure

I build with AI coding agents (Claude Code) on my own server. They wrote the code, the tests and the documents from a written
specification, and separate AI sessions reviewed the design. The demo narration is an AI clone of my own voice. An AI agent
drafted this text from measured facts and I read it before sending. I run the service and I am responsible for it.
