# Base Sepolia (testnet) funding

Draft record for the Base Sepolia mirror deployment (ADR on mirror mode, PRD scope unchanged).
Every value below is testnet ETH with no monetary value. All four wallets are project wallets:
they are internal, never counted as users, and listed in `config/limits.json` project wallets
once the contracts are deployed.

## Project wallets (Base Sepolia, chain 84532)

| Role | Address |
| --- | --- |
| deployer | `0x167824453d13170eAE2A8cB0fD74f8E7Af8E5371` |
| attester (relayer) | `0xBC98b8E65a8E95C4d3cc7d95f250e341Be0bf490` |
| faucet wallet 1 (Ethereum Sepolia) | `0x530B27ee38C3cdAE829b2b0A68b834567e015e63` |
| faucet wallet 2 (unused) | `0x8C998Da66597b6D161793a6e0a8A03a869Fa0596` |

## Funding path, 7 Dec 2026 (UTC)

1. Faucet drip on Ethereum Sepolia to faucet wallet 1: 0.05 ETH,
   tx `0x1bf7834a1ca6e038dbd5ff788113be80db440700f502a0be2eead23365ba37b0` (block 12291082).
2. L1 deposit through the Base Sepolia `L1StandardBridge` proxy
   `0xfd0Bf71F60660E2f608ed56e1659C450eB113120` (`OTHER_BRIDGE` read back as
   `0x4200000000000000000000000000000000000010`): `depositETHTo(deployer, 200000, 0x)` with
   0.049 ETH, tx `0x35aa73c45d666cacdd142a90bb7fedd564d5924dc896d9b2f0b398b3a555b56c`
   (Sepolia block 12291692, status 1).
3. L2 deposit transaction on Base Sepolia:
   `0x852dcb9412612f589c40cc0ab3d4ba217c14c7564bd7134a650e3a50ec97d4d1` (block 68818671,
   value 0.049 ETH to the L2 cross-domain messenger), about five minutes after the L1 tx.
4. One third to the attester: 0.01633 ETH,
   tx `0xf621e43524c4de3b69247414d0aa5d5d205cf0adfe0e24106ecae5e2b40209af` (block 68818976).

## Balances read back (public RPC, Base Sepolia block 68818986)

| Wallet | Balance (wei) |
| --- | --- |
| deployer | 32669873999999503 |
| attester | 16330000000000000 |

Explorer: https://base-sepolia.blockscout.com/address/0x167824453d13170eAE2A8cB0fD74f8E7Af8E5371
