# Security policy

Pegang is a read-only agent for existing holders of tokenized stocks on Base. It never trades, never holds funds and
never asks a holder to approve a spend. The contracts that are live today run on Base Sepolia (testnet) only.

The full self-review (contract scope, owner and attester powers, what a key leak means, API limits, privacy and an
18-item checklist mapped to code and tests) is in [`docs/SECURITY.md`](docs/SECURITY.md). It is a written review by the
builder, not an external audit.

## What is in scope

- The contracts in `contracts/src` and their deployments listed in `config/sepolia.json` and `config/mainnet.json`.
- The public API (`/v1`, `/mcp`) and the web app at https://pegang.sasateguh.com.
- The relay routes that write a holder pass, a follow or a dividend receipt on Base Sepolia.
- The scripts in `scripts/` and the deploy files in `deploy/`.

Third-party services the app reads (public RPC hosts, block explorers, price sources) are out of scope; please report
problems with them to their owners.

## Supported versions

Only the `main` branch and the deploy tag recorded in `deploy/CURRENT_TAG` are supported. The contracts cannot be
upgraded: a fix ships as a new deployment, and the config files then point to the new address.

## How to report

Please report privately and do not put details in a public issue.

1. Use **Report a vulnerability** under this repository's Security tab (GitHub private vulnerability reporting).
2. If that button is not shown, open an issue titled `Security contact` with no details. The maintainer will reply with
   a private channel.

Include the affected file or route, the steps to reproduce and what an attacker gains. Expect a first reply within
three working days. Please give a reasonable time for a fix before any public disclosure.

## Safe testing

Test against a local anvil chain or Base Sepolia. Do not load the public API beyond its published rate limits, and do
not mint passes, follows or receipts on the live relay for wallets you do not control.
