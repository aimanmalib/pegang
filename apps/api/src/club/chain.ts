// Club reads on the PegangPass contract (PRD 4.3.2, 4.8): the latest ClubJoined holders of one token that are still in
// the club, read from logs over the last limits.json club.members_lookback_blocks in chunks of club.logs_chunk_blocks.
// A refused or failed log query gives null (the page says so) instead of a partial list.
import { parseAbi, parseAbiItem, type PublicClient } from "viem";
import type { Hex } from "../engine/types.js";
import { memo } from "../pass/chain.js";

const CLUB_JOINED = parseAbiItem("event ClubJoined(address indexed holder, address indexed token)");
const IN_CLUB = parseAbi(["function inClub(address holder, address token) view returns (bool)"]);

export interface JoinLimits {
  members_max: number;
  members_lookback_blocks: number;
  logs_chunk_blocks: number;
}

export interface ClubMember {
  address: Hex;
  /** Block of the latest ClubJoined for this holder and token. */
  block: bigint;
}

export interface ClubJoins {
  /** Block the logs end at and inClub was read at. */
  block: bigint;
  members: ClubMember[];
}

export type RecentJoins = (token: Hex, exclude: Hex[]) => Promise<ClubJoins | null>;

export function recentJoins(client: PublicClient, pass: Hex, l: JoinLimits, cacheS: number): RecentJoins {
  const cache = memo<ClubJoins | null>(cacheS, 200);
  const load = async (token: Hex, exclude: Set<string>): Promise<ClubJoins> => {
    const head = await client.getBlockNumber({ cacheTime: 0 });
    const floor = head > BigInt(l.members_lookback_blocks) ? head - BigInt(l.members_lookback_blocks) : 0n;
    const seen = new Map<string, ClubMember>();
    // Newest chunk first; stop once enough distinct holders are found (some may have left since).
    for (let to = head; to >= floor && seen.size < l.members_max * 2; to -= BigInt(l.logs_chunk_blocks)) {
      const from = to - BigInt(l.logs_chunk_blocks) + 1n > floor ? to - BigInt(l.logs_chunk_blocks) + 1n : floor;
      const logs = await client.getLogs({ address: pass, event: CLUB_JOINED, args: { token }, fromBlock: from, toBlock: to });
      for (const log of [...logs].reverse()) {
        const holder = log.args.holder?.toLowerCase();
        if (holder && !exclude.has(holder) && !seen.has(holder)) seen.set(holder, { address: holder as Hex, block: log.blockNumber ?? to });
      }
      if (from === floor) break;
    }
    const still = await Promise.all(
      [...seen.values()].map((m) => client.readContract({ address: pass, abi: IN_CLUB, functionName: "inClub", args: [m.address, token], blockNumber: head })),
    );
    return { block: head, members: [...seen.values()].filter((_, i) => still[i]).slice(0, l.members_max) };
  };
  return (token, exclude) => {
    const ex = new Set(exclude.map((x) => x.toLowerCase()));
    return cache(`j:${token.toLowerCase()}:${[...ex].sort().join(",")}`, () => load(token, ex)).catch(() => null);
  };
}
