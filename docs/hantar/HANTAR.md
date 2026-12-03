# Submission material: Stocks Maxxing Season

> Superseded by [BORANG.md](BORANG.md) on 3 December 2026: this event takes an X post with a video plus a submission form,
> not a Devpost page. Kept for history; do not paste from this file.

> Shared template (D36). Copy field by field into the event form: https://www.base.org/stocksmaxxing
> **Who writes the text is decided by `POLISI-AI.md` first.** Machine check: `semak_hantar` (limits, video, links, repo); the
> limit for each field lives in the entry's `hantar.json`.

## Manual checklist (a machine cannot check these)

- [ ] Official rules read again today (closing date, video limit, language, track), not an old label.
- [ ] `POLISI-AI.md` filled from the official text; who writes each field below matches it.
- [ ] Video is Public (or Unlisted when allowed) and marked "No, it's not made for kids" (owner account).
- [ ] Live link opened in a private browser window and on a phone.
- [ ] Repository: README names the event, how to run it, and the AI disclosure; no secrets in history.
- [ ] No placeholders left: TODO, TBD, lorem, `<<TBD name>>`.
- [ ] Every claim is true and can be checked (what was not tested goes under Limitations).
- [ ] **The owner presses Submit personally, by hand.** No form automation, nobody submits on the owner's behalf.
- [ ] After Submit: the entry status is set to `dihantar` with the project page URL.

## README check (30 November 2026, README at c522044)

- **How:** the repository is private, so the README was checked through the HTML that GitHub renders
  (`gh api -H 'Accept: application/vnd.github.html+json'`) for `README.md` and `README.ms.md`.
- **Images:** 7 in each README (logo, 2 badges, 3 product screens, architecture diagram). Every relative image is in
  `git ls-tree HEAD`; both badges return HTTP 200 from shields.io.
- **Links:** 14 section links in `README.md` and 14 in `README.ms.md`, all match a heading. Every relative file link is
  tracked. Every `https://` link returns HTTP 200 (live app, wallet, token, feed, `skill.md`, `openapi.json`, Sasa Teguh
  and builder pages).
- **Render:** the API HTML with images from a clean `git archive`, in Chromium at 1280 px and WebKit iPhone 13: no broken
  image (smallest `naturalWidth` 76 px), no sideways scroll (`scrollWidth` equals `clientWidth`, 1280 and 390).
- **Numbers still true:** `forge test` on the host gives 72 tests passed in 7 suites; p95 2.94 s matches `docs/MEASURED.md`;
  no code commit since the Depot run that gave the other test counts.
- **Internal notes:** `git ls-files` lists none of the owner's internal notes; nothing to move.
- **Remaining:** GitHub public page capture (Chromium + WebKit) runs after the owner makes the repo public; until then
  checked through the API render.

---

## Project name
Pegang

## Tagline
The agent for people who already hold Coinbase tokenized stocks on Base.

## Track / category
Agentic Stock Finance

## Try it
- Live app: https://pegang.sasateguh.com
- Video: the YouTube link, added by the owner after uploading the video
- Repository: private; access for judges on request

## One sentence
Pegang is an agent for people who already hold Coinbase tokenized stocks on Base: it shows what their tokens represent today and tells them when that changes.

## Short description (700 characters at most)
Paste a wallet. Pegang shows what your tokenized stock tokens represent right now: share-equivalent units after the multiplier, the distributions that arrived without a notice, and the gap between the pool price and the reference price. It watches every token every five minutes and posts each change as a notice. Pegang never trades, never holds funds and never tells anyone to buy or sell.

## About the project
<!-- description start -->
## Inspiration
Most stock token projects help people buy. Wallets on Base already hold NVDAc, AAPLc, TSLAc and the rest, and nobody tells them what changes. When a company pays a dividend the token does not send cash. Its multiplier goes up, so each token stands for a little more of a share. No message reaches the wallet.

## What it does
Paste a wallet and Pegang shows every tokenized stock token it holds, in tokens and in share-equivalent units, with the multiplier history and the pool price next to the reference price. Every number opens a source note: the block, the contract or the feed it came from. The agent checks every token on a fixed cycle and writes a notice when a multiplier update is scheduled, applied or withdrawn, when a new token appears, or when a token's paused features change. A weekly report sums up each weekend. Tanya Pegang answers plain language questions about the multiplier, distributions and the pool gap from the same data, and refuses advice, price prediction, tax and legal questions. Other agents can read the same data through a JSON API and a `skill.md` file. The app is in English and Bahasa Melayu.

## How we built it
A TypeScript indexer reads balances and multipliers from Base through public RPC endpoints, the token list from Coinbase and pool data from GeckoTerminal, and keeps them in SQLite. The agent and the web API (Fastify and viem) share that database; the web app uses Vite and React. Two small Solidity contracts, tested with Foundry, hold the token registry and notice log, and a free, non-transferable Holder Pass with EIP-712 dividend receipts. I build with AI coding agents; see the AI section.

## Challenges we ran into
Tokenized stock tokens on Base are precompiles, so a contract balance check has to be simulated on mainnet before the pass can launch. Public RPC endpoints rate limit hard, so the engine queues reads, falls back between endpoints and marks a figure stale instead of guessing.

## Accomplishments that we're proud of
A cold wallet lookup for wallets that hold 3 or more tokens has a p95 of 2.94 s through the public site, under a 4 s target (`docs/MEASURED.md`). Every figure on a wallet page names its source.

## What we learned
A multiplier is easy to read and hard to explain. Showing share-equivalent units next to the token count made the change visible without any advice.

## What's next
Deploy the two contracts to Base mainnet and switch on the Holder Pass, personal briefings and dividend receipts.
<!-- description end -->

## Traction (filled from `/api/stats` on submission day; block number stated)
The contracts are not deployed (see Limitations), so there are no passes or onchain transactions to count. Pegang monitors <<TBD tokens>> tokenized stock tokens and has recorded <<TBD distributions>> distributions and <<TBD ratio>> multiplier changes. Live numbers: pegang.sasateguh.com/stats

## Limitations
- The contracts are not on Base mainnet yet, so the Holder Pass, briefings and dividend receipts are not live.
- Tanya Pegang uses a language model. Its safety check is a run on 18 held-out questions, each refused or declined; the pattern filter in front of the model catches known wordings only.
- Until the contracts are deployed, `/pass` shows a preview of the share card with example symbols and no pass number.
- Telegram alerts are not built.
- A Holder Pass checks the balance when it is taken, not afterwards.

## Use of AI tools
- **In the product:** Tanya Pegang (`/ask`) answers questions with a language model, from the site's own data. Advice, price prediction, tax and legal questions are refused.
- **In development:** AI coding agents (Claude Code) on my own server wrote the code, tests and documentation from a written specification; separate AI review sessions challenged the design.
- **In the video and this page:** the video narration is a synthetic voice, labelled on the end card. This text was drafted by an AI agent from measured facts.

## Built with
TypeScript, Node.js, Fastify, viem, better-sqlite3, React, Vite, wagmi, Solidity, Foundry, OpenZeppelin, Base, GeckoTerminal API
