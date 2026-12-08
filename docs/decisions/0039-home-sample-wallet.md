# 0039 Home page sample wallet and network-labelled number strip

Date: 2026-12-08 · Status: accepted · Slice: TM3

## Context

A visitor without a holding wallet had no way to see a wallet page from the home page, and the number strip mixed figures read
from Base mainnet with counts recorded by our contracts on Base Sepolia (testnet) without saying which network each came from.

## Decision

- `config/limits.json web.sample_wallet` names one public NVDAc holder (the wallet the home capture and the browser tests read).
  The API reports it in `/api/meta` as `sampleWallet`; the home page shows an outlined "See a sample wallet" button under the
  lookup form that opens `/w/<address>`. The row keeps its height while meta loads so the form does not move. `null` hides it.
- The strip has two labelled groups: "Base mainnet, read only" (tokens monitored, notices, distributions) and
  "Base Sepolia (testnet)" (distinct users, agent notices posted on chain, links to both contracts on Blockscout). Users and agent
  notices stay separate figures; 0 is shown as 0. The Sepolia group shows only with `flags.mint_ui` and Sepolia counts present.
- A unit test checks the sample wallet is no project wallet on any chain (`config/sepolia.json projectWallets`,
  `config/mainnet.json wallets`) and equals `content/media/home.json wallet`.

## Alternatives

Importing `config/limits.json` into the web bundle would avoid the meta round trip but ships every web limit to the browser and
needs a rebuild to change the wallet. Meta is already loaded on every page.

## Undo

Set `web.sample_wallet` to `null` to hide the button; revert this slice's commit to restore the single strip.
