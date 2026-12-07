# 0035: Base Sepolia deployment script with the builder-code suffix

Status: accepted (2026-12-07, SP3)

## Context
The mirror contracts (ADR 0029, 0030) go to Base Sepolia once. Every Pegang transaction must carry the ERC-8021 builder-code
suffix for `bc_odn9ipy6` (KP10), including the deployment itself. `forge script` broadcasts the calldata it builds and has no
way to append bytes to it, so `contracts/script/Deploy.s.sol` cannot meet that rule.

## Decision
- `scripts/chain/deploy-sepolia.mjs` (viem) sends each transaction itself: creation of `PegangAgentMirror` and
  `PegangPassMirror`, `setAttester`, then `listMany` in batches of `MAX_LIST_BATCH`, each with the suffix appended to the
  calldata. For a creation the suffix follows the ABI-encoded constructor arguments; the constructors decode only the bytes
  they need, so the extra trailing bytes do not change the result. The script reads each transaction back and stops when the
  suffix is missing or the transaction reverted.
- Bytecode comes from the Foundry artifacts (`forge build`), so the deployed code is the code the forge tests cover.
  `Deploy.s.sol` stays for anvil and for the mainnet path.
- Inputs live in `config/sepolia.json` (chain id, RPC, explorer, site, pass base URI); the script adds the deployment fields to
  the same file and writes `evidence/sepolia-deploy.json`. The token list is the monitored set from our own `/v1/tokens`.
- Progress is kept in `state/sepolia-deploy.json` (ignored) so a rerun resumes: deployed contracts are not deployed again,
  `setAttester` is skipped when already set, and only tokens with `listed(token) == false` are listed.
- `listed` is read through Multicall3: 236 single reads in parallel hit HTTP 429 on `sepolia.base.org`.
- Pass metadata base URI `https://pegang.sasateguh.com/api/pass/sepolia/`, so Sepolia pass ids never collide with mainnet ones.
  The owner can change it with `setBaseURI`.
- `noticesOnchainFromId` = the API's notice count at deploy time + 1: older notices are never written on chain (KP22).
- `projectWallets` lists the deployer and attester on both networks and the two Ethereum Sepolia faucet wallets.

## Consequences
Sourcify reports a runtime exact match; the creation match stays empty because the creation input ends with the suffix. To
undo: the contracts cannot be removed; a new deployment means deleting `state/sepolia-deploy.json`, restoring the input-only
`config/sepolia.json` and running the script again, which gives new addresses.
