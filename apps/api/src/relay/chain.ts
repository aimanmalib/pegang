// Chain access for the relay: reads on the mirror contracts (Base Sepolia, or anvil in tests), Base mainnet balances at the
// head block, and the sender. Every relayed transaction is simulated first (a call that would revert costs no gas), then
// sent from the relayer account with the ERC-8021 builder-code suffix appended to the calldata (KP10), and waited for.
import { concat, encodeFunctionData, parseAbi, type Account, type PublicClient, type WalletClient } from "viem";
import type { Hex } from "../engine/types.js";

export const MIRROR_ABI = parseAbi([
  "function passOf(address) view returns (uint256)",
  "function clubsOf(address) view returns (address[])",
  "function isFollowing(address, address) view returns (bool)",
  "function mintFor(address holder, address[] tokens, uint256 mainnetBlock, bytes32 consentHash, uint64 deadline, bytes sig) returns (uint256)",
  "function joinFor(address holder, address[] tokens, uint256 mainnetBlock, bytes32 consentHash, uint64 deadline, bytes sig)",
  "function followFor(address follower, address token, bool on, bytes32 consentHash, uint64 deadline, bytes sig)",
  "function collectFor(address holder, address token, uint256 updateBlock, uint256 shareDeltaE18, uint64 deadline, bytes sig)",
]);
const AGENT_ABI = parseAbi(["function listed(address) view returns (bool)"]);
const ERC20_ABI = parseAbi(["function balanceOf(address) view returns (uint256)"]);

export type RelayFunction = "mintFor" | "joinFor" | "followFor" | "collectFor";

export interface MirrorReads {
  passOf: (holder: Hex) => Promise<bigint>;
  clubsOf: (holder: Hex) => Promise<Hex[]>;
  isFollowing: (follower: Hex, token: Hex) => Promise<boolean>;
  listed: (token: Hex) => Promise<boolean>;
}

export interface MainnetReads {
  head: () => Promise<bigint>;
  balanceOf: (wallet: Hex, token: Hex, block: bigint) => Promise<bigint>;
}

/** Sends one relayed call: `onSent` gets the txid as soon as the node accepts it (so it is recorded before the wait),
 * then the promise resolves with the txid once mined successfully; throws on a simulated or mined revert. */
export type RelaySend = (functionName: RelayFunction, args: readonly unknown[], onSent: (hash: Hex) => void) => Promise<Hex>;

export function mirrorReads(client: PublicClient, agent: Hex, pass: Hex): MirrorReads {
  const read = <T>(address: Hex, abi: typeof MIRROR_ABI | typeof AGENT_ABI, functionName: string, args: unknown[]) =>
    client.readContract({ address, abi, functionName, args } as never) as Promise<T>;
  return {
    passOf: (h) => read<bigint>(pass, MIRROR_ABI, "passOf", [h]),
    clubsOf: async (h) => (await read<Hex[]>(pass, MIRROR_ABI, "clubsOf", [h])).map((t) => t.toLowerCase() as Hex),
    isFollowing: (f, t) => read<boolean>(pass, MIRROR_ABI, "isFollowing", [f, t]),
    listed: (t) => read<boolean>(agent, AGENT_ABI, "listed", [t]),
  };
}

export function mainnetReads(client: PublicClient): MainnetReads {
  return {
    head: () => client.getBlockNumber({ cacheTime: 0 }),
    balanceOf: (w, t, blockNumber) => client.readContract({ address: t, abi: ERC20_ABI, functionName: "balanceOf", args: [w], blockNumber }),
  };
}

export function relaySender(o: { client: PublicClient; wallet: WalletClient; account: Account | Hex; pass: Hex; suffix: Hex; confirmTimeoutMs?: number }): RelaySend {
  return async (functionName, args, onSent) => {
    const call = { address: o.pass, abi: MIRROR_ABI, functionName, args, account: o.account } as never;
    await o.client.simulateContract(call);
    const data = concat([encodeFunctionData({ abi: MIRROR_ABI, functionName, args } as never), o.suffix]);
    const hash = await o.wallet.sendTransaction({ account: o.account, to: o.pass, data, chain: null } as never);
    onSent(hash);
    const r = await o.client.waitForTransactionReceipt({ hash, timeout: o.confirmTimeoutMs ?? 60_000 });
    if (r.status !== "success") throw new Error(`reverted ${hash}`);
    return hash;
  };
}
