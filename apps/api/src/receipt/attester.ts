// The attester signer for receipts in production: the key comes from the container environment at run time and must
// belong to the attester address in config/mainnet.json. The key value is never logged or returned.
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "../engine/types.js";
import { keySigner, type ReceiptSigner } from "./voucher.js";

export function attesterSigner(key: string | undefined, expected: Hex): ReceiptSigner | null {
  if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) return null;
  try {
    if (privateKeyToAccount(key as Hex).address.toLowerCase() !== expected.toLowerCase()) return null;
  } catch {
    return null;
  }
  return keySigner(key as Hex);
}
