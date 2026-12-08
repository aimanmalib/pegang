// viem side of the notice agent (NoticePoster): PegangAgent on Base Sepolia (or anvil in tests). Every transaction is
// simulated first, then sent from the attester with the ERC-8021 builder-code suffix appended to the calldata (KP10).
// Notice logs are read from the intent's block (less a margin) in pages no wider than the RPC accepts, filtered by the
// indexed token and kind, and matched by uri.
import { concat, encodeFunctionData, parseAbi, parseEventLogs, type Account, type PublicClient, type WalletClient } from "viem";
import type { Hex } from "../engine/types.js";
import type { NoticePoster } from "./cycle.js";

export const AGENT_ABI = parseAbi([
  "function listed(address) view returns (bool)",
  "function list(address token, string symbol)",
  "function post(address token, uint8 kind, bytes32 dataHash, string uri) returns (uint256)",
  "event Notice(uint256 indexed id, address indexed token, uint8 indexed kind, bytes32 dataHash, string uri)",
]);

export interface PosterOptions {
  client: PublicClient;
  wallet: WalletClient;
  account: Account | Hex;
  chainId: number;
  agent: Hex;
  suffix: Hex;
  deployBlock: bigint;
  /** limits.json agent.log_page_blocks: blocks in one eth_getLogs page (sepolia.base.org refuses more than 200). */
  pageBlocks: bigint;
  /** limits.json agent.log_margin_blocks: blocks searched before the head stored with the intent. */
  marginBlocks: bigint;
  /** limits.json agent.post_gas: gas of one post, for the low-funds warn. */
  postGas: bigint;
  confirmTimeoutMs?: number;
}

export function noticePoster(o: PosterOptions): NoticePoster {
  const from = typeof o.account === "string" ? o.account : o.account.address;
  const send = async (functionName: "list" | "post", args: readonly unknown[], onSent?: (h: Hex) => void) => {
    await o.client.simulateContract({ address: o.agent, abi: AGENT_ABI, functionName, args, account: o.account } as never);
    const data = concat([encodeFunctionData({ abi: AGENT_ABI, functionName, args } as never), o.suffix]);
    const hash = await o.wallet.sendTransaction({ account: o.account, to: o.agent, data, chain: null } as never);
    onSent?.(hash);
    const r = await o.client.waitForTransactionReceipt({ hash, timeout: o.confirmTimeoutMs ?? 60_000 });
    if (r.status !== "success") throw new Error(`reverted ${hash}`);
    return r;
  };
  return {
    chainId: o.chainId,
    isListed: (token) => o.client.readContract({ address: o.agent, abi: AGENT_ABI, functionName: "listed", args: [token] }),
    list: async (token, symbol) => (await send("list", [token, symbol])).transactionHash,
    post: async (token, kind, dataHash, uri, onSent) => {
      const r = await send("post", [token, kind, dataHash, uri], onSent);
      const ev = parseEventLogs({ abi: AGENT_ABI, eventName: "Notice", logs: r.logs }).find((l) => l.address.toLowerCase() === o.agent.toLowerCase());
      if (!ev) throw new Error(`no Notice log in ${r.transactionHash}`);
      return { txHash: r.transactionHash, id: ev.args.id };
    },
    head: () => o.client.getBlockNumber({ cacheTime: 0 }),
    findNotice: async (token, kind, uri, fromBlock) => {
      const head = await o.client.getBlockNumber({ cacheTime: 0 });
      const wanted = fromBlock === null ? o.deployBlock : fromBlock - o.marginBlocks;
      for (let start = wanted > o.deployBlock ? wanted : o.deployBlock; start <= head; start += o.pageBlocks) {
        const end = start + o.pageBlocks - 1n < head ? start + o.pageBlocks - 1n : head;
        const logs = await o.client.getContractEvents({ address: o.agent, abi: AGENT_ABI, eventName: "Notice", args: { token, kind }, fromBlock: start, toBlock: end });
        const hit = logs.find((l) => l.args.uri === uri);
        if (hit) return { txHash: hit.transactionHash, id: hit.args.id as bigint };
      }
      return null;
    },
    txState: async (hash) => {
      const r = await o.client.getTransactionReceipt({ hash }).catch(() => null);
      if (r) return r.status === "success" ? "success" : "failed";
      const tx = await o.client.getTransaction({ hash }).catch(() => null);
      return tx ? "pending" : "missing";
    },
    lowFunds: async (notices) => {
      const [balance, gasPrice] = await Promise.all([o.client.getBalance({ address: from }), o.client.getGasPrice()]);
      return balance < gasPrice * o.postGas * BigInt(notices);
    },
  };
}
