# Traction: how the numbers are counted

Every traction number in the README, the submission form draft ([`BORANG.md`](BORANG.md)) and on
[pegang.sasateguh.com/stats](https://pegang.sasateguh.com/stats) comes from one count, made by
[`scripts/chain/audit-sepolia.mjs`](../../scripts/chain/audit-sepolia.mjs) from the contract logs on Base Sepolia (testnet,
chain 84532). Nothing is on Base mainnet yet; the Base Dashboard shows mainnet Builder Code activity only, so it shows none
for this project.

## What is counted

- **Distinct users**: wallets that hold a Holder Pass (`PassIssued.holder`) together with wallets that follow at least one token
  now (their last `Followed` or `Unfollowed` for that token is `Followed`), each wallet once, minus the project wallets below.
- **Agent notices**: `Notice` events written by the agent. They are the agent's own work and are never added to users.
- **Project wallets**, left out of every count and listed with explorer links on `/stats`: the mainnet deployer
  `0xFaCbE4B460931876bdab31D19E610a2242a19BfD` and attester `0x6A15f27c0cDf494115C1747aCDCc01cD07775e8E`, the Base Sepolia
  deployer `0x167824453d13170eAE2A8cB0fD74f8E7Af8E5371` and attester `0xBC98b8E65a8E95C4d3cc7d95f250e341Be0bf490`, and two
  Sepolia faucet wallets `0x530B27ee38C3cdAE829b2b0A68b834567e015e63` and `0x8C998Da66597b6D161793a6e0a8A03a869Fa0596`.
  The list lives in [`config/sepolia.json`](../../config/sepolia.json) (`projectWallets`).

Contracts: `PegangAgent` mirror
[`0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7`](https://base-sepolia.blockscout.com/address/0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7)
and `PegangPass` mirror
[`0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C`](https://base-sepolia.blockscout.com/address/0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C).
Every transaction the relayer sends carries Builder Code `bc_odn9ipy6` as an ERC-8021 suffix.

## Recount it yourself

```sh
node scripts/chain/audit-sepolia.mjs --json
```

It reads the logs from public Base Sepolia endpoints and prints `distinctUsers`, `notices`, `passes`, `followers` and
`projectHits` (events from project wallets, which are not counted). Each dated run is kept in
[`evidence/measured/`](../../evidence/measured/).

## The same count with the CDP SQL API

This query is written for anyone with a Coinbase Developer Platform account. The project does not run it (it has no such
account); `audit-sepolia.mjs` above is the equivalent check that is run. Event signatures are read from the contract source
in [`contracts/src/PegangPass.sol`](../../contracts/src/PegangPass.sol).

```sql
WITH follows AS (
  SELECT lower(parameters['follower']) AS wallet,
         lower(parameters['token']) AS token,
         argMax(event_signature, (block_number, log_index)) AS last_event
  FROM base_sepolia.events
  WHERE address = lower('0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C')
    AND event_signature IN ('Followed(address,address,bytes32)', 'Unfollowed(address,address)')
  GROUP BY wallet, token
),
users AS (
  SELECT lower(parameters['holder']) AS wallet
  FROM base_sepolia.events
  WHERE address = lower('0x25B683CaC1608fc5cD1e609fFe259B8acA882B5C')
    AND event_signature = 'PassIssued(address,uint256,uint256,bytes32)'
  UNION ALL
  SELECT wallet FROM follows WHERE last_event = 'Followed(address,address,bytes32)'
)
SELECT count(DISTINCT wallet) AS distinct_users
FROM users
WHERE wallet NOT IN (
  lower('0xFaCbE4B460931876bdab31D19E610a2242a19BfD'), lower('0x6A15f27c0cDf494115C1747aCDCc01cD07775e8E'),
  lower('0x167824453d13170eAE2A8cB0fD74f8E7Af8E5371'), lower('0xBC98b8E65a8E95C4d3cc7d95f250e341Be0bf490'),
  lower('0x530B27ee38C3cdAE829b2b0A68b834567e015e63'), lower('0x8C998Da66597b6D161793a6e0a8A03a869Fa0596')
);
```

Agent notices, kept apart from users:

```sql
SELECT count(*) AS agent_notices
FROM base_sepolia.events
WHERE address = lower('0xA9AF5Ab10D477503B047B9Ec63a2fE0A4FfB8FA7')
  AND event_signature = 'Notice(uint256,address,uint8,bytes32,string)';
```

## Usage off chain

`/v1/stats` (`usage`) counts wallet lookups, API calls from programs, agent document fetches and MCP calls per UTC day. A
wallet looked up twice in a day counts once, through a keyed hash whose key lives in memory only and changes every day; no
address, IP or browser string is stored. Our own measuring scripts (header `x-pegang-measure`), this server and the project
wallets are left out.
