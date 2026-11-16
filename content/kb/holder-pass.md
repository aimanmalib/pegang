---
title: The Pegang Holder Pass
source: https://pegang.sasateguh.com/skill.md
keywords: pass, holder pass, mint, non-transferable, soulbound, erc-5192, free, club, gas, builder code
---
The Holder Pass is a free, non-transferable token (ERC-5192) on Base. The pass contract checks the wallet's own token balance when the pass is taken; a wallet with no balance cannot take one. The wallet pays only the network fee.

The pass marks a wallet as a member of a token's holder club. Pegang never takes custody: the contracts accept no ETH and never pull tokens. Transactions carry the Pegang builder code suffix (ERC-8021).
