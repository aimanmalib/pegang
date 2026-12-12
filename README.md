<p align="center"><img src="evidence/submission/logo-512.png" width="112" height="112" alt="Pegang logo"></p>

<h1 align="center">Pegang</h1>

<p align="center"><!-- video:start --><a href="https://youtu.be/CRYd3v8kPPE">▶︎ video, 116 s</a><!-- video:end --></p>

<p align="center"><a href="https://pegang.sasateguh.com"><img src="https://img.shields.io/website?url=https%3A%2F%2Fpegang.sasateguh.com&label=live%20app" alt="Live app status"></a> <img src="https://img.shields.io/badge/Stocks%20Maxxing%20Season-Agentic%20Stock%20Finance-1F5C46" alt="Stocks Maxxing Season, Agentic Stock Finance track"></p>

<p align="center"><b>The agent for people who already hold.</b> · <i>Ejen untuk orang yang sudah memegang.</i><br>
<a href="https://pegang.sasateguh.com">Live app</a> · <a href="#judges-in-2-minutes">Judges in 2 minutes</a> · <a href="#quick-start">Quick start</a> · <a href="https://pegang.sasateguh.com/skill.md">Agent skill</a> · <a href="https://pegang.sasateguh.com/openapi.json">OpenAPI</a> · <a href="docs/ARCHITECTURE.md">Architecture</a> · <a href="docs/SECURITY.md">Security</a> · <a href="README.ms.md">Bahasa Melayu</a><br>
Built in Malaysia by <a href="https://aimanmalib.com">Aiman Malib</a> · <a href="https://sasateguh.com">Sasa Teguh</a></p>

Measured on 11 Dec 2026: Pegang reads 236 tokenized stock tokens on Base and has written 173 agent notices, 3 of them also on Base Sepolia (testnet). Outside programs made 14 MCP calls in the last 7 days.

<p align="center"><img src="evidence/submission/01-home.png" alt="Pegang home page on the live site, desktop"></p>

Wallets on Base hold Coinbase tokenized stocks such as NVDAc, AAPLc and TSLAc. When a company pays a dividend, the
token does not send cash: its multiplier goes up, so each token stands for a little more of a share. Nothing arrives in the wallet
to say so. The pool price on a decentralized exchange can also drift away from the reference price, and a wallet app does not show
the gap.

Pegang is an agent for people who already hold Coinbase tokenized stocks on Base: it shows what their tokens represent today and
tells them when that changes. Paste a wallet and see share-equivalent units after the multiplier, every distribution that arrived
through the multiplier, and the pool price next to the reference price. Every number says which block, contract or feed it came
from.

Built for Stocks Maxxing Season (Base Builder Quest), Agentic Stock Finance track.


## Judges in 2 minutes

| Criterion | Where to see it |
| --- | --- |
| **Traction, 50 %**: real usage, verified onchain | Not on Base mainnet yet. On Base Sepolia (testnet) the mirror contracts [`PegangAgent`](https://base-sepolia.blockscout.com/address/0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7) and [`PegangPass`](https://base-sepolia.blockscout.com/address/0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C) record Holder Passes, token follows and agent notices, every transaction with Builder Code `bc_odn9ipy6`. [/stats](https://pegang.sasateguh.com/stats) counts distinct wallets with a pass or a follow, lists the project wallets it leaves out, and shows agent notices apart as agent work. Audit on 11 December 2026 at Base Sepolia block 70409631 ([`evidence/measured/sepolia-audit-20261211-1543.json`](evidence/measured/sepolia-audit-20261211-1543.json)): 0 wallets with a pass or a follow, and 3 agent notices, the first the [JNJc multiplier change](https://base-sepolia.blockscout.com/tx/0x157c51463a0f17c2acb39d87928878661e3e5a65114443165e68317e98b1ffde) (agent work, not users). Off chain, counted without keeping any address, in the 7 days to 11 December 2026: 14 MCP calls, 22 reads of the agent skill files, 2 wallet lookups and 1 API call from a program, with our own measuring left out ([`/v1/stats`](https://pegang.sasateguh.com/v1/stats), `usage`). How to recount, including a CDP SQL query: [`docs/hantar/TRACTION.md`](docs/hantar/TRACTION.md). |
| **Product, 25 %**: utility, creativity, execution | [A real holder wallet](https://pegang.sasateguh.com/w/0x8e740d5fa742b763cd82159894b9919ed57e4f70) (screens below), [NVDAc token page](https://pegang.sasateguh.com/t/NVDAc), [agent notices](https://pegang.sasateguh.com/feed), the read-only API for other agents ([https://pegang.sasateguh.com/skill.md](https://pegang.sasateguh.com/skill.md)), and [Tests and numbers](#tests-and-numbers). |
| **Build in public, 25 %**: dated progress posts and community growth | [`docs/BUILD-LOG.md`](docs/BUILD-LOG.md), one dated line per build step since 15 November 2026, and the commit history. Drafts of the progress posts, each with the measurement behind its numbers, are in [`docs/bip/`](docs/bip/). Published posts on X are linked under [Build in public](#build-in-public). This README claims no community numbers. |

To run it yourself, see [Quick start](#quick-start): one command from a fresh clone.

<p align="center"><img src="evidence/submission/02-wallet.png" width="620" alt="Wallet page on the live site, desktop: one NVDAc holding with token units, share-equivalent units, value, units from dividend events and the pool against the reference price, each with its Base block"> <img src="evidence/submission/06-wallet-iphone13.png" width="182" alt="The same wallet page on an iPhone 13 (WebKit)"></p>

## Build in public

Progress posts published from the project account on X, oldest first. The list is written by
[`scripts/bip/readme-bip.mjs`](scripts/bip/readme-bip.mjs) from `config/bip.json`; every build step is dated in
[`docs/BUILD-LOG.md`](docs/BUILD-LOG.md).

<!-- bip:start -->
- 2026-12-09: [Day 25](https://x.com/aimanmalib_/status/2130649211217781212)
- 2026-12-11: [Day 26](https://x.com/aimanmalib_/status/2131179937952600395)
- 2026-12-12: [Day 28](https://x.com/aimanmalib_/status/2131547983099633852)
- 2026-12-12: [Submission post](https://x.com/aimanmalib_/status/2131592819534180862)
<!-- bip:end -->

## What works today

- **Wallet page** (`/w/<address>`): every tokenized stock token the wallet holds, in tokens and in share-equivalent units, with the
  multiplier history and a source note on each figure.
- **Token pages** (`/t/<symbol>`): multiplier changes, the pool against the reference price, and the agent's notices for that token.
- **Agent**: checks every token on a fixed cycle and writes a notice when a new token appears, a multiplier update is scheduled,
  withdrawn or applied, or a token's paused features change. Notices appear in `/feed`.
- **Weekly report** (`/weekly`): built every Monday from the price ticks of the weekend before.
- **Tanya Pegang** (`/ask`): questions in plain language about the multiplier, distributions and the pool gap, answered from
  the site's own data. It does not answer advice, price prediction, tax or legal questions.
- **For agents**: a read-only JSON API under `/v1`, described in https://pegang.sasateguh.com/openapi.json and
  https://pegang.sasateguh.com/skill.md. The same reads are a read-only MCP server at `POST https://pegang.sasateguh.com/mcp`
  with four tools (`wallet_units`, `token_multiplier`, `notices`, `ask`); none of them writes, signs or sends a transaction.
  Published to the official MCP Registry as [`io.github.aimanmalib/pegang`](https://registry.modelcontextprotocol.io/v0/servers?search=io.github.aimanmalib/pegang).
  Also listed on Glama: https://glama.ai/mcp/connectors/io.github.aimanmalib/pegang.
  Free use is 60 requests per minute per client IP. Past that, `/v1` and `/mcp` answer HTTP 402 with x402 terms: wait, or pay
  USD 0.001 in test USDC on Base Sepolia (testnet). Payment is optional and settled only after a 2xx answer.
- **Bankr skill** (`/bankr`): the same reads as a read-only skill file for agents built on Bankr; submitted to the Bankr
  skills catalog (under review) in [BankrBot/skills#915](https://github.com/BankrBot/skills/pull/915). Pegang is not affiliated with Bankr.
- **English and Bahasa Melayu** throughout; all interface text lives in `config/i18n/`.

- **Holder Pass, follows and dividend receipts on Base Sepolia (testnet)** (`/pass`, `/t/<symbol>`): a wallet signs in, Pegang
  checks its balances on Base mainnet, and the project's relayer sends the transaction to the testnet contracts, so the wallet needs
  no test ether and never switches network. Each pass has metadata at `/api/pass/sepolia/<id>`.

The same flows on Base mainnet, and personal briefings, wait for the contracts on Base mainnet.

## Quick start

You need Node.js 22 or newer (with corepack, which ships with Node) and internet access, because the agent reads Base through public
RPC endpoints.

```bash
git clone https://github.com/aimanmalib/pegang.git
cd pegang
bash scripts/start-local.sh
```

The script installs the locked dependencies, builds the web app and the API, then starts the agent and the web/API process
together. Open http://127.0.0.1:8080 once http://127.0.0.1:8080/api/health answers `{"status":"ok",…}`; use `PORT=3000` before the
command for another port, and Ctrl-C stops both. On 29 November 2026 this ran from a clean `git archive` of the repository: the
health check, the home page, a wallet page and the agent skill page each answered HTTP 200 within two minutes of the command
started (install and build included), and the agent had read the token list within half a minute more.

## How it works

![Architecture](evidence/architecture.png)

The engine reads balances and multipliers straight from Base through public RPC endpoints, the token list from Coinbase and pool
data from GeckoTerminal. The agent compares each cycle with the last and records what changed. The web app and the API read the
same database. Two small contracts, `PegangAgent` (token registry and notice log) and `PegangPass` (free, non-transferable pass and
EIP-712 dividend receipts), live in `contracts/`. More detail: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Contracts

Not deployed to Base mainnet yet. The contracts are tested with Foundry, including invariant tests and runs against a local fork.

Mirror deployment on Base Sepolia (testnet), 7 December 2026: `PegangAgentMirror` [`0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7`](https://base-sepolia.blockscout.com/address/0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7) and
`PegangPassMirror` [`0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C`](https://base-sepolia.blockscout.com/address/0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C), both a runtime exact match on Sourcify. Transactions, the builder-code check and
the funding path are in [`evidence/sepolia.md`](evidence/sepolia.md); `node scripts/chain/audit-sepolia.mjs` recounts users and
notices from the contract logs.

## What Pegang does not do

- It does not trade: no swap, no buy or sell button, no order routing, no link to a trading venue.
- It does not hold funds: no contract accepts ether or moves tokens, and nobody approves Pegang to spend anything.
- It does not issue a token, sell anything or take royalties. The Holder Pass is free and cannot be transferred.
- It does not give advice: no ratings, forecasts, price predictions or suggestions to buy, sell or hold.
- It does not claim rights: a pass is not a share, a vote or any relationship with an issuer, Coinbase or Base.

## Tests and numbers

Counts from the full repository gate (`bash scripts/gerbang-ujian.sh`) on Depot CI, run `zmgj7ckw7w`, 29 November 2026. All tests run
offline against recorded fixtures.

| What | Command | Result, 29 Nov 2026 |
| --- | --- | --- |
| Lint and typecheck | `pnpm lint`, `pnpm typecheck` | pass |
| API, engine and web server unit tests | `pnpm --filter api test` | 264 tests in 27 files, all pass |
| Repository checks (config, i18n, forbidden phrases) | `pnpm test` | 50 tests in 9 files, all pass |
| Data spike replay and build-in-public scripts | `pnpm test:spike`, `pnpm test:bip` | 5 and 4 tests, all pass |
| Contracts (unit, fuzz, invariant) | `cd contracts && forge test` | 72 tests in 7 suites, all pass; 100.00 % line coverage of `contracts/src` |
| Browser check, desktop and iPhone 13 WebKit | `python3 e2e/web_shots.py <out-dir>` | not in the gate: it needs a browser and a running site |

Measured numbers live in [`docs/MEASURED.md`](docs/MEASURED.md), generated by `scripts/measure/`. The cold wallet lookup through the
public site, for wallets holding 3 or more tokens, had a p95 of 2.94 s against a 4 s target (18 lookups, measured 16 November 2026).

## Limitations

- The contracts are not on Base mainnet yet. The Holder Pass, follows and receipts run on Base Sepolia, a test network where
  tokens have no value; personal briefings wait for Base mainnet.
- Tanya Pegang uses a language model. Its safety check is a run on 18 held-out questions, each refused or declined
  (`evidence/ask-eval.md`); the pattern filter in front of the model catches known wordings only, so new wordings reach the model.
- Telegram alerts are not built.
- Data comes from public RPC endpoints and GeckoTerminal. When they are slow or refuse requests, figures are marked stale rather
  than guessed.
- A Holder Pass checks the balance when it is taken, not afterwards. One person can hold several addresses.

See [`docs/SECURITY.md`](docs/SECURITY.md) for the full list.

## Video

The demo (116 s) shows the SNDKc notice posted seven hours before the change took effect, a holder wallet in share equivalents, the notice feed and weekly report, one notice transaction on Base Sepolia, the Holder Pass page, Ask Pegang declining to give advice, and the API, MCP server (four read-only tools) and skill file. The same video in two places:

<!-- videos:start -->
- YouTube (Unlisted, 116 s): https://youtu.be/CRYd3v8kPPE
- Loom, the same video: https://www.loom.com/share/7ae03c3aa0d944c69506ea2a3834226c
<!-- videos:end -->

## Documentation

| Document | What it covers |
| --- | --- |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Components, data flow, deploy |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Contract scope, keys, API, privacy, self-review |
| [`docs/MEASURED.md`](docs/MEASURED.md) | Measured performance |
| [`docs/DESIGN.md`](docs/DESIGN.md) | Visual design brief |
| [docs/decisions/](docs/decisions/) | Architecture decision records |
| [`docs/BUILD-LOG.md`](docs/BUILD-LOG.md) | One line per build step |

## Disclaimer

Pegang is an independent information tool. It is not affiliated with or endorsed by Coinbase, Base, or any company whose stock is
referenced. A Holder Pass shows that a wallet held a token when the pass was issued. It gives no rights in any company and has no
monetary value. Pegang does not trade, hold funds, or give investment advice. Coinbase tokenized stocks are available only to persons
in eligible jurisdictions outside the United States.

## License

The contracts in `contracts/` will be released under the MIT license. Everything else: all rights reserved, until the owner decides
otherwise.

## Work with Sasa Teguh

I built this project. I run [Sasa Teguh](https://sasateguh.com), a studio in Malaysia that builds websites found on Google and in AI answers, and sets up systems like this one for businesses.

[Book a call](https://sasateguh.com/book) · hello@sasateguh.com · [More from Sasa Teguh](https://github.com/sasateguh)
