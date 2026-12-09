# 0052 Wallet page next steps follow the mint_ui flag

Date: 2026-12-09

## Context
The wallet page `/w/<address>` showed "Holder Pass opens when the contract goes live." to every holder of a monitored
token without reading any flag, while the Base Sepolia (testnet) pass flow and follow relay were already on. A holder who
looked up a wallet had no path from the page to the pass or to following a token.

## Decision
- When the wallet holds at least one monitored token and `/api/meta` reports `mintUi` (from `config/flags.json mint_ui`),
  the page shows two links styled as buttons: "Take the free Holder Pass" to `/pass` (primary) and "Follow <symbol>" to
  `/t/<symbol>` (secondary). "Free" means the relay pays gas; there is no reward or incentive.
- The followed symbol is the holding with the largest share-equivalent value; when no holding has a price, the first
  holding in the list (`apps/web/src/wallet-next.ts`).
- With `mint_ui` off the old `wallet.passSoon` line comes back and no buttons show.
- Copy lives in `config/i18n/{en,ms}.json` keys `wallet.takePass` and `wallet.follow`.

## Rollback
Set `mint_ui` to false in `config/flags.json` (restores the old line), or revert the commit.
