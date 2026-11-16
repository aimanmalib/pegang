---
title: The Coinbase Tokenized Stocks API
source: https://api.coinbase.com/v1/tokenized-stocks
keywords: api, coinbase api, list, chains, total supply, metadata, prospectus, corporate actions, first mint date, data source
---
The Coinbase Tokenized Stocks API is read-only and does not require an API key. It lists tokens, the chains they live on (Base mainnet, chain id 8453), total supply, metadata, prospectuses and corporate actions. No endpoint accepts a wallet address.

Pegang refreshes the token list from this API and follows only tokens that have a first mint date. Wallet balances come from Base itself, never from this API.
