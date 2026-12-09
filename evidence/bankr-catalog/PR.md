Add pegang skill: read-only share-equivalent units and multiplier notices for Coinbase tokenized stocks on Base

## What it answers

Pegang reads Coinbase tokenized stocks on Base (chain id 8453) for wallets that already hold them. The skill lets an agent answer:

- how many share-equivalent units a wallet holds (raw balance x multiplier / 1e18), and the units added by distributions while it held the token
- what the multiplier of a token such as NVDAc is now, whether a change is scheduled, and every recorded change with its block
- which multiplier notices the Pegang agent published, oldest first

Every figure carries the block or time it was read at, and the answer links the public page for that token or notice on https://pegang.sasateguh.com.

## Safety

- Read-only: every route is a `GET` on https://pegang.sasateguh.com/v1, with no key, no account and no wallet signature.
- The skill never builds, signs or sends a transaction, and never asks for a private key.
- No trading, swaps, orders or links to trading venues. No advice: it never says whether to buy, sell or hold.
- Requests are limited to 60 per minute per IP; a 429 answer carries `retry-after`, and the skill tells the agent to wait.
- Pegang is not affiliated with or endorsed by Bankr, Coinbase, Base or any listed company. A Pegang figure gives no rights in any company.

## Files

- `pegang/SKILL.md`: front matter, routes, how to answer, what the skill does not do, two examples (a token and a wallet)
- `pegang/catalog.json`: provider, demo, setup and install
- `pegang/logo.svg`: the Pegang mark
- `README.md`: one row in the Available Skills table

## Tested

Each route named in `SKILL.md` was called on https://pegang.sasateguh.com and is a `GET` in https://pegang.sasateguh.com/openapi.json.
