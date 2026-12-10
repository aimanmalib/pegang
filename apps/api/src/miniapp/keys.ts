// App key check for mini app events (J2m, ADR 0067): KeyRegistry.keyDataOf(fid, key) on OP Mainnet through a keyless public
// RPC (config/miniapp.json notify.key_registry). Active = state 1 (added) and key type 1 (Ed25519). Answers are reused for
// limits.json miniapp_notify.key_cache_s; a read that fails throws, so the event is refused with 503 and the host retries.
import { createPublicClient, http, parseAbi } from "viem";
import type { KeyActive } from "./jfs.js";

const ABI = parseAbi(["function keyDataOf(uint256 fid, bytes key) view returns ((uint8 state, uint32 keyType))"]);

export type KeyData = (fid: number, key: `0x${string}`) => Promise<{ state: number; keyType: number }>;

export function registryKeyData(rpc: string, address: `0x${string}`): KeyData {
  const client = createPublicClient({ transport: http(rpc, { retryCount: 1, timeout: 8000 }) });
  return (fid, key) => client.readContract({ address, abi: ABI, functionName: "keyDataOf", args: [BigInt(fid), key] });
}

export function keyActiveCached(read: KeyData, cacheS: number, nowS: () => number = () => Math.floor(Date.now() / 1000)): KeyActive {
  const seen = new Map<string, { active: boolean; until: number }>();
  return async (fid, key) => {
    const id = `${fid}:${key}`;
    const hit = seen.get(id);
    if (hit && hit.until > nowS()) return hit.active;
    const d = await read(fid, key);
    const active = d.state === 1 && d.keyType === 1;
    if (seen.size > 10_000) seen.clear();
    seen.set(id, { active, until: nowS() + cacheS });
    return active;
  };
}
