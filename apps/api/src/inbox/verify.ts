// Sign-in signature check against Base mainnet (ADR 0058). Three kinds of account sign the same EIP-4361 text:
// an EOA (ECDSA recovery, no RPC call), a deployed smart account (ERC-1271 isValidSignature) and a smart account
// that does not exist yet, such as a new Base Account (ERC-6492: the wrapper carries the factory call, run in a
// deployless eth_call before ERC-1271). The relay grants publish this same signed message as the holder's consent.
import { hashMessage, isAddressEqual, isErc6492Signature, parseAbi, recoverAddress, type PublicClient } from "viem";
import type { Hex } from "../engine/types.js";
import type { VerifySignature } from "./session.js";

const ERC1271 = parseAbi(["function isValidSignature(bytes32 hash, bytes signature) view returns (bytes4)"]);
const ERC1271_MAGIC = "0x1626ba7e";
/** EIP-7702 delegation designator: the account is still an EOA and signs with its own key. */
const DELEGATED = "0xef0100";

type Reader = Pick<PublicClient, "getCode" | "readContract" | "verifyHash">;

export function chainVerifier(client: Reader): VerifySignature {
  return async (address: Hex, message: string, signature: Hex) => {
    const hash = hashMessage(message);
    if (isErc6492Signature(signature)) return client.verifyHash({ address, hash, signature });
    const code = await client.getCode({ address });
    if (code && code !== "0x" && !code.toLowerCase().startsWith(DELEGATED)) {
      const r = await client.readContract({ address, abi: ERC1271, functionName: "isValidSignature", args: [hash, signature] }).catch(() => null);
      return r === ERC1271_MAGIC;
    }
    try {
      return isAddressEqual(await recoverAddress({ hash, signature }), address);
    } catch {
      return false;
    }
  };
}
