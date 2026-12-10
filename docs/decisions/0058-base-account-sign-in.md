# 0058. Base Account sign-in: passkey smart accounts on the existing EIP-4361 flow

Date: 2026-12-10. Status: accepted.

## Context

Most people who hold a tokenized stock do not have a browser wallet extension. A Base Account is a smart account
whose key is a passkey on the device, so it needs no extension or app. Pegang's sign-in (P3b) already has the
server write an EIP-4361 message that the wallet signs. The relay (SP4a, ADR 0030) publishes that signed message
as the holder's consent with every pass and follow grant. Smart accounts sign in three shapes. An EOA gives an `ECDSA`
signature. A deployed account answers ERC-1271 `isValidSignature`. A new Base Account usually has no code on Base
mainnet yet, so it gives an ERC-6492 signature that wraps the factory call.

## Decision

- Web: the wagmi `baseAccount` connector (`@base-org/account` 2.6.0, published 2026-10-29, pinned) is registered first.
  `WalletButtons` draws it as the single main button with a one-line passkey hint, then EIP-6963 browser wallets, then
  the Coinbase Wallet SDK. `/pass`, the follow button, `/inbox` and receipts share this component. The SDK loads in its
  own chunk. Its telemetry is turned off (`preference.telemetry: false`) because it would inject an inline analytics
  script, which our CSP blocks (the browser test saw the console errors), and would report visits to a third party.
- The relay pages connect on the sign-in chain (`/api/pass/sepolia/config` `chainId`, Base mainnet), so a Base Account
  signs for Base mainnet. That matters because its signature is bound to the chain id the server verifies on.
- Server: `apps/api/src/inbox/verify.ts` replaces `publicClient.verifyMessage` with three explicit paths. An ERC-6492
  wrapper goes to viem `verifyHash` (deployless universal validator), with no deployment. Code at the address (not an
  EIP-7702 delegation designator) goes to ERC-1271 `isValidSignature` and compares the answer with `0x1626ba7e`. Anything else uses `ECDSA`
  recovery, with no RPC call. Nonce, domain, chain id and cookie checks in `Sessions` are unchanged.
- Grants: the user never signs typed data. Pass and follow grants (KP23) are EIP-712 data signed by the attester. The
  holder's consent is the EIP-4361 signature above, embedded in the consent document whose hash the grant carries. A
  smart-account consent is therefore checked by the same verifier and needs no separate `verifyTypedData` path.
  Balance checks stay on Base mainnet for the signed-in address, and the Sepolia relayer pays gas as before.
  `projectWallets` stay excluded.
- Tests: `apps/api/test-anvil/smart-account.anvil.test.ts` uses `contracts/test/mocks/MockSmartWallet.sol` (test mock
  only; `contracts/src` and the Foundry tests are unchanged). It covers EOA, deployed ERC-1271 and undeployed ERC-6492
  accepted, and the 6492 account still has no code afterwards. It covers wrong owner, a signature made for another
  chain, another domain and another chain id refused. Removing the 6492 branch turns the 6492 case red.
  `apps/web/test/wallet-buttons.test.ts` checks the order and labels, and `e2e/pass_relay.py` checks the main button
  in Chromium and WebKit.

## Consequences

- Sign-in with a Base Account is two prompts: connect, then sign the server's message. A one-prompt `wallet_connect`
  with the `signInWithEthereum` capability would need a nonce that is not tied to an address. That would change the P3b
  nonce scheme, which this row keeps as it is.
- Rollback: remove the connector from `walletConfig`. The verifier keeps accepting EOAs exactly as before.
