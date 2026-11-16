// Read-only access to the Pegang contracts (PRD 4.3.2) for the pass pages, cards and chain stats. Every answer carries the
// block it was read at. Results are cached for limits.json pass.cache_s so page views do not multiply RPC calls.
import { createPublicClient, http, parseAbi, type PublicClient } from "viem";
import type { Hex } from "../engine/types.js";

export const PASS_ABI = parseAbi([
  "function passOf(address) view returns (uint256)",
  "function since(uint256) view returns (uint256)",
  "function ownerOf(uint256) view returns (address)",
  "function clubsOf(address) view returns (address[])",
  "function receiptCount(address) view returns (uint256)",
  "function totalPasses() view returns (uint256)",
  "function minted() view returns (uint256)",
  "function clubSize(address) view returns (uint256)",
  "function mint(address[] tokens) returns (uint256)",
  "function collected(address holder, address token, uint256 updateBlock) view returns (bool)",
  "function collect(address token, uint256 updateBlock, uint256 shareDeltaE18, uint64 deadline, bytes sig)",
]);
const AGENT_ABI = parseAbi(["function noticeCount() view returns (uint256)", "function listed(address) view returns (bool)"]);
const ERC20_ABI = parseAbi(["function balanceOf(address) view returns (uint256)"]);

export interface PassContracts {
  chainId: number;
  agent: Hex;
  pass: Hex;
  rpc: string;
}

export interface HolderRead {
  block: bigint;
  id: bigint;
  since: bigint;
  clubs: Hex[];
  receipts: bigint;
}

export interface PassReader {
  contracts: PassContracts;
  /** `fresh` skips the cache and replaces the cached entry (the mint decision must see the current chain). */
  holder(address: Hex, fresh?: boolean): Promise<HolderRead>;
  ownerOf(id: bigint): Promise<Hex | null>;
  totals(tokens: Hex[]): Promise<{ block: bigint; passes: bigint; minted: bigint; notices: bigint; clubSizes: bigint[] }>;
  balances(address: Hex, tokens: Hex[]): Promise<{ block: bigint; balances: bigint[]; listed: boolean[] }>;
}

/** Small time-bounded memo keyed by string; the oldest entry goes first when full. Failures and results `keep` rejects
 * are not kept (a wallet without a pass may mint one a second later). */
export function memo<T>(ttlS: number, max: number, nowMs: () => number = Date.now, keep: (v: T) => boolean = () => true) {
  const store = new Map<string, { at: number; value: Promise<T> }>();
  return (key: string, load: () => Promise<T>, fresh = false): Promise<T> => {
    const hit = store.get(key);
    if (!fresh && hit && nowMs() - hit.at < ttlS * 1000) return hit.value;
    const value = load();
    value.then((v) => !keep(v) && store.get(key)?.value === value && store.delete(key)).catch(() => store.delete(key));
    store.delete(key);
    store.set(key, { at: nowMs(), value });
    if (store.size > max) store.delete(store.keys().next().value as string);
    return value;
  };
}

export function passReader(contracts: PassContracts, cacheS: number, client?: PublicClient): PassReader {
  const c = client ?? createPublicClient({ transport: http(contracts.rpc, { retryCount: 1, timeout: 15_000 }) });
  const at = async () => c.getBlockNumber({ cacheTime: 0 });
  const read = <T>(address: Hex, abi: typeof PASS_ABI | typeof AGENT_ABI | typeof ERC20_ABI, functionName: string, args: unknown[], blockNumber: bigint) =>
    c.readContract({ address, abi, functionName, args, blockNumber } as never) as Promise<T>;
  const cache = memo<unknown>(cacheS, 500, Date.now, (v) => !(v && typeof v === "object" && "id" in v && (v as HolderRead).id === 0n));
  const { pass, agent } = contracts;

  return {
    contracts,
    holder: (address, fresh = false) =>
      cache(
        `h:${address.toLowerCase()}`,
        async () => {
        const block = await at();
        const id = await read<bigint>(pass, PASS_ABI, "passOf", [address], block);
        if (id === 0n) return { block, id, since: 0n, clubs: [], receipts: 0n };
        const [since, clubs, receipts] = await Promise.all([
          read<bigint>(pass, PASS_ABI, "since", [id], block),
          read<Hex[]>(pass, PASS_ABI, "clubsOf", [address], block),
          read<bigint>(pass, PASS_ABI, "receiptCount", [address], block),
        ]);
        return { block, id, since, clubs, receipts };
        },
        fresh,
      ) as Promise<HolderRead>,
    ownerOf: (id) =>
      cache(`o:${id}`, async () => {
        const block = await at();
        return read<Hex>(pass, PASS_ABI, "ownerOf", [id], block).catch(() => null);
      }) as Promise<Hex | null>,
    totals: (tokens) =>
      cache(`t:${tokens.join(",")}`, async () => {
        const block = await at();
        const [passes, minted, notices, ...clubSizes] = await Promise.all([
          read<bigint>(pass, PASS_ABI, "totalPasses", [], block),
          read<bigint>(pass, PASS_ABI, "minted", [], block),
          read<bigint>(agent, AGENT_ABI, "noticeCount", [], block),
          ...tokens.map((t) => read<bigint>(pass, PASS_ABI, "clubSize", [t], block)),
        ]);
        return { block, passes, minted, notices, clubSizes };
      }) as ReturnType<PassReader["totals"]>,
    balances: async (address, tokens) => {
      const block = await at();
      const [balances, listed] = await Promise.all([
        Promise.all(tokens.map((t) => read<bigint>(t, ERC20_ABI, "balanceOf", [address], block).catch(() => 0n))),
        Promise.all(tokens.map((t) => read<boolean>(agent, AGENT_ABI, "listed", [t], block))),
      ]);
      return { block, balances, listed };
    },
  };
}
