// EIP-712 dividend receipt vouchers (PRD 4.3.2): the typed data PegangPass.collect checks, the share delta of one
// distribution, and two signers (the attester key in production, an unlocked anvil account in browser tests).
import type { WalletClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { RAW_SCALE } from "../engine/position.js";
import type { Hex } from "../engine/types.js";

/** Domain name and version are fixed in PegangPass (EIP712("Pegang", "1")); the shared vector test pins them. */
export const RECEIPT_DOMAIN = { name: "Pegang", version: "1" } as const;

export const RECEIPT_TYPES = {
  Receipt: [
    { name: "holder", type: "address" },
    { name: "token", type: "address" },
    { name: "updateBlock", type: "uint256" },
    { name: "shareDeltaE18", type: "uint256" },
    { name: "deadline", type: "uint64" },
  ],
} as const;

export interface ReceiptDomain {
  chainId: number;
  verifyingContract: Hex;
}

export interface ReceiptMessage {
  holder: Hex;
  token: Hex;
  updateBlock: bigint;
  shareDeltaE18: bigint;
  deadline: bigint;
}

export function receiptTypedData(domain: ReceiptDomain, message: ReceiptMessage) {
  return {
    domain: { ...RECEIPT_DOMAIN, chainId: domain.chainId, verifyingContract: domain.verifyingContract },
    types: RECEIPT_TYPES,
    primaryType: "Receipt" as const,
    message,
  };
}

/**
 * Share-equivalent units added by one distribution, scaled by 1e18: delta_i = raw_i / 10^8 x (after_i - before_i) / 1e18
 * (PRD 4.4.5), so delta_i x 1e18 = raw_i x (after_i - before_i) / 10^8, rounded down.
 */
export function shareDeltaE18(raw: bigint, before: bigint, after: bigint): bigint {
  return after > before ? (raw * (after - before)) / RAW_SCALE : 0n;
}

export type ReceiptSigner = (domain: ReceiptDomain, message: ReceiptMessage) => Promise<Hex>;

/** Signs with a private key held in memory only (the attester key from the container environment). */
export function keySigner(key: Hex): ReceiptSigner {
  const account = privateKeyToAccount(key);
  return (domain, message) => account.signTypedData(receiptTypedData(domain, message));
}

/** Signs through eth_signTypedData_v4 on a node that holds the account unlocked (anvil dev accounts in browser tests). */
export function rpcSigner(client: WalletClient, address: Hex): ReceiptSigner {
  return (domain, message) => client.signTypedData({ account: address, ...receiptTypedData(domain, message) });
}
