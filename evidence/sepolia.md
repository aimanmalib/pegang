# Base Sepolia (testnet) funding

Record of the Base Sepolia mirror deployment (ADR 0029, 0035; PRD scope unchanged).
Every value below is testnet ETH with no monetary value. All four wallets are project wallets:
they are internal, never counted as users, and listed in `config/sepolia.json` `projectWallets`
together with the two Base mainnet project wallets.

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

## Project test funding check, 9 Dec 2026 (UTC)

Plan item P20t allowed at most two testnet transfers from the deployer above to the gas wallets of two
other test projects, only when a receiving wallet held under 0.002 ETH. Read on Base Sepolia block
69569534 (17:02 UTC, `cast balance` on https://sepolia.base.org, chain id 84532 checked first): both
receiving wallets already held more than 0.039 ETH, so no transfer was sent. Deployer balance at the
same read: 32608183403810533 wei (0.0326 ETH). Had a transfer been sent it would be project test
funding, not usage, and it would not appear in any count (`scripts/chain/audit-sepolia.mjs` reads
only the events of the Pegang agent and pass contracts and excludes project wallets).

## Mirror contracts, 7 Dec 2026 (UTC)

Deployed by `scripts/chain/deploy-sepolia.mjs` from the deployer above (ADR 0035). Every transaction below is project setup:
no pass, notice or receipt was created, and none of these transactions counts as usage. Each one carries the ERC-8021
builder-code suffix `0x62635f6f646e39697079360b0080218021802180218021802180218021` (`bc_odn9ipy6`) at the end of its calldata; the script read each
transaction back and checked the suffix before going on.

| Contract | Address | Sourcify |
| --- | --- | --- |
| PegangAgentMirror | [`0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7`](https://base-sepolia.blockscout.com/address/0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7) | [runtime exact match](https://sourcify.dev/server/v2/contract/84532/0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7) |
| PegangPassMirror | [`0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C`](https://base-sepolia.blockscout.com/address/0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C) | [runtime exact match](https://sourcify.dev/server/v2/contract/84532/0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C) |

Deploy block 68822058. Attester (relayer) `0xBC98b8E65a8E95C4d3cc7d95f250e341Be0bf490`. Listed tokens: 236 (the monitored
Base mainnet addresses from `/v1/tokens`, mirrored without a code check). Pass metadata base URI:
`https://pegang.sasateguh.com/api/pass/sepolia/`. On-chain notices start at notice id 171 (`noticesOnchainFromId`).

| Step | Transaction | Block | Gas used |
| --- | --- | --- | --- |
| deploy PegangAgentMirror | [`0x7169a5e59ea83b26…`](https://base-sepolia.blockscout.com/tx/0x7169a5e59ea83b265033c7447aff8b892059dfdc48307a563d87a6f5d381e440) | 68822058 | 736161 |
| deploy PegangPassMirror | [`0x43d1d8108e093c23…`](https://base-sepolia.blockscout.com/tx/0x43d1d8108e093c23725ca518762a7ac58d8b785263237ba6522bb93068e0dfbc) | 68822069 | 3236366 |
| setAttester | [`0x60e23b3f0d6d673a…`](https://base-sepolia.blockscout.com/tx/0x60e23b3f0d6d673a4c1873e14fb60a709fced23f52f74ef910a43bb1d1ee0d39) | 68822080 | 48191 |
| listMany 1 | [`0x0cb1f98c44016654…`](https://base-sepolia.blockscout.com/tx/0x0cb1f98c440166548b1e98c9ef8b4315960828fcc291d28b6d3b3032d9b60a75) | 68822155 | 1060774 |
| listMany 2 | [`0x4a5ac9897f3bd068…`](https://base-sepolia.blockscout.com/tx/0x4a5ac9897f3bd068ea52ec35e150c83f87864b225e276998a8ffb6cab9a46042) | 68822166 | 1060798 |
| listMany 3 | [`0x067cd8bf4039d95f…`](https://base-sepolia.blockscout.com/tx/0x067cd8bf4039d95fbba4ccf6a8bcb5eb57695122bde308517c9b8253cca515e7) | 68822177 | 1060750 |
| listMany 4 | [`0xf0c4111708d70cfb…`](https://base-sepolia.blockscout.com/tx/0xf0c4111708d70cfbd39422f80e19c7249f7ac9125cb37e86ecc4d7d517787af4) | 68822187 | 1060714 |
| listMany 5 | [`0xccc57ed05bea6948…`](https://base-sepolia.blockscout.com/tx/0xccc57ed05bea6948bad4a7fa4b92f17db245ca5b99a675f92f792dc3b10f049a) | 68822197 | 1060750 |
| listMany 6 | [`0x9a1d39fd5e86dcd8…`](https://base-sepolia.blockscout.com/tx/0x9a1d39fd5e86dcd8ded0770ab2c99d3e2ace5395fb9cff6810f7dc9a2a91db73) | 68822207 | 957262 |

Checks: `eth_getCode` is non-empty for both addresses; the input of the first transaction ends with the suffix;
`listed(token)` is true for all listed tokens (one multicall after the last batch). Sourcify reports a runtime exact match
for both contracts; the creation match is empty because the creation input carries the builder-code suffix after the
constructor arguments.
