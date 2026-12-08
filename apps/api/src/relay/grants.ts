// Mirror mode grants (ADR 0030, KP23): EIP-712 PassGrant and FollowGrant typed data that PegangPassMirror checks against
// agent.attester(), plus the consent document the grant points at. The consent document is canonical JSON (keys sorted,
// no spaces) so anyone can fetch it, hash it with keccak256 and compare with the consentHash in the contract event.
import { keccak256, stringToBytes, type WalletClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "../engine/types.js";
import { RECEIPT_DOMAIN, type ReceiptDomain } from "../receipt/voucher.js";

export const GRANT_TYPES = {
  PassGrant: [
    { name: "holder", type: "address" },
    { name: "tokensHash", type: "bytes32" },
    { name: "mainnetBlock", type: "uint256" },
    { name: "consentHash", type: "bytes32" },
    { name: "deadline", type: "uint64" },
  ],
  FollowGrant: [
    { name: "follower", type: "address" },
    { name: "token", type: "address" },
    { name: "on", type: "bool" },
    { name: "consentHash", type: "bytes32" },
    { name: "deadline", type: "uint64" },
  ],
} as const;

export interface PassGrant {
  holder: Hex;
  tokens: Hex[];
  mainnetBlock: bigint;
  consentHash: Hex;
  deadline: bigint;
}

export interface FollowGrant {
  follower: Hex;
  token: Hex;
  on: boolean;
  consentHash: Hex;
  deadline: bigint;
}

/** keccak256 of the token addresses, each left-padded to 32 bytes, in call order (PegangPass.hashPassGrant). */
export function tokensHash(tokens: Hex[]): Hex {
  const body = tokens.map((t) => t.slice(2).toLowerCase().padStart(64, "0")).join("");
  return keccak256(`0x${body}`);
}

const domainOf = (d: ReceiptDomain) => ({ ...RECEIPT_DOMAIN, chainId: d.chainId, verifyingContract: d.verifyingContract });

export function passGrantTypedData(d: ReceiptDomain, g: PassGrant) {
  const { holder, mainnetBlock, consentHash, deadline } = g;
  return {
    domain: domainOf(d),
    types: { PassGrant: GRANT_TYPES.PassGrant },
    primaryType: "PassGrant" as const,
    message: { holder, tokensHash: tokensHash(g.tokens), mainnetBlock, consentHash, deadline },
  };
}

export function followGrantTypedData(d: ReceiptDomain, g: FollowGrant) {
  return { domain: domainOf(d), types: { FollowGrant: GRANT_TYPES.FollowGrant }, primaryType: "FollowGrant" as const, message: g };
}

export interface GrantSigner {
  pass: (d: ReceiptDomain, g: PassGrant) => Promise<Hex>;
  follow: (d: ReceiptDomain, g: FollowGrant) => Promise<Hex>;
}

/** Signs with a private key held in memory only (the Sepolia attester key from the container environment). */
export function keyGrantSigner(key: Hex): GrantSigner {
  const a = privateKeyToAccount(key);
  return { pass: (d, g) => a.signTypedData(passGrantTypedData(d, g)), follow: (d, g) => a.signTypedData(followGrantTypedData(d, g)) };
}

/** Signs through eth_signTypedData_v4 on a node holding the account unlocked (anvil dev accounts in tests). */
export function rpcGrantSigner(client: WalletClient, account: Hex): GrantSigner {
  return {
    pass: (d, g) => client.signTypedData({ account, ...passGrantTypedData(d, g) }),
    follow: (d, g) => client.signTypedData({ account, ...followGrantTypedData(d, g) }),
  };
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** Canonical JSON: object keys sorted, no whitespace. */
export function canonical(v: Json): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k] as Json)}`).join(",")}}`;
  return JSON.stringify(v);
}

export const consentHash = (doc: string): Hex => keccak256(stringToBytes(doc));
export type { Json };
