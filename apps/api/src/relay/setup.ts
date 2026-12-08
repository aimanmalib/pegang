// Relay wiring (SP4a): config/sepolia.json (contracts, projectWallets, builder suffix), limits.json relay, the Sepolia
// attester key from the container environment (never logged; must match sepolia.json attester), Base mainnet balances
// for eligibility, and the receipt vouchers re-used with the mirror domain. Tests and the anvil preview pass their own
// clients, signer and sender.
import { createPublicClient, createWalletClient, http, parseAbi, type PublicClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { loadConfig } from "../config.js";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import { memo } from "../pass/chain.js";
import type { Candidate } from "../pass/view.js";
import { keySigner, type ReceiptSigner } from "../receipt/voucher.js";
import { vouchersFor, type ReceiptLimits } from "../receipt/vouchers.js";
import { dbSymbols } from "../receipt/setup.js";
import { mainnetReads, mirrorReads, relaySender, type MainnetReads, type MirrorReads, type RelaySend } from "./chain.js";
import { keyGrantSigner, type GrantSigner } from "./grants.js";
import type { RelayRouteDeps } from "./routes.js";
import { relay, type RelayLimits } from "./service.js";
import { RelayStore } from "./store.js";

export interface SepoliaConfig {
  chainId: number;
  rpc: string;
  explorer: string;
  agent: Hex | null;
  pass: Hex | null;
  attester: Hex;
  builderSuffix: Hex;
  projectWallets: { role: string; chainId: number; address: Hex }[];
}

export interface RelayContracts {
  chainId: number;
  agent: Hex;
  pass: Hex;
  explorer: string;
}

export const relayLimits = () => loadConfig<{ relay: RelayLimits & { eligible_cache_s: number } }>("limits").relay;

/** What the /pass page needs to run the Sepolia flow. `chainId` and `rpc` are the sign-in chain (Base mainnet in
 * production) the wallet library connects to; the mirror network is under `network`. The wallet never switches chain. */
export interface RelayPublic {
  chainId: number;
  rpc: string;
  agent: Hex;
  pass: Hex;
  dataSuffix: Hex;
  maxTokens: number;
  network: { chainId: number; explorer: string };
}

export interface RelayParts {
  contracts: RelayContracts;
  /** The chain wallets sign in on (the inbox session chain) and an RPC for it. */
  signIn: { chainId: number; rpc: string };
  store: RelayStore;
  mirror: MirrorReads;
  mirrorClient: PublicClient;
  mainnet: MainnetReads & { chainId: number };
  sign: GrantSigner;
  receiptSign: ReceiptSigner;
  send: RelaySend;
  projectWallets: Hex[];
  candidates: () => Candidate[];
  /** Base mainnet balance at a past block (archive), for receipt vouchers. */
  balanceAt: (wallet: Hex, token: Hex, block: bigint) => Promise<bigint>;
  db: Db;
  symbol?: (token: Hex) => string;
  nowS?: () => number;
}

const COLLECTED = parseAbi(["function collected(address holder, address token, uint256 updateBlock) view returns (bool)"]);

/** Route dependencies for one server; sessions, cookie, origin and IP come from the inbox wiring. */
export function relayRoutes(p: RelayParts, base: Pick<RelayRouteDeps, "sessions" | "cookie" | "origin" | "ip">): RelayRouteDeps & { info: RelayPublic } {
  const limits = relayLimits();
  const receipt = loadConfig<{ receipt: ReceiptLimits }>("limits").receipt;
  const r = relay({
    store: p.store,
    mirror: p.mirror,
    mainnet: p.mainnet,
    sign: p.sign,
    send: p.send,
    domain: { chainId: p.contracts.chainId, verifyingContract: p.contracts.pass },
    projectWallets: new Set(p.projectWallets.map((w) => w.toLowerCase())),
    limits,
    ...(p.nowS ? { nowS: p.nowS } : {}),
  });
  const cache = memo<Awaited<ReturnType<RelayRouteDeps["eligible"]>>>(limits.eligible_cache_s, 500);
  const eligible = (a: Hex) =>
    cache(a, async () => {
      const block = await p.mainnet.head();
      const cands = p.candidates();
      const [bal, id] = await Promise.all([Promise.all(cands.map((c) => p.mainnet.balanceOf(a, c.address, block).catch(() => 0n))), p.mirror.passOf(a)]);
      const clubs = id === 0n ? [] : await p.mirror.clubsOf(a);
      const tokens = cands.filter((_, i) => (bal[i] ?? 0n) > 0n).slice(0, limits.pass.max_tokens);
      return { block: block.toString(), passId: id === 0n ? null : id.toString(), clubs, tokens };
    }, true);
  const symbol = p.symbol ?? dbSymbols(p.db);
  const vouchers: RelayRouteDeps["vouchers"] = async (address, token) => {
    const v = await vouchersFor(
      p.db,
      {
        clubs: async (a) => ((await p.mirror.passOf(a)) === 0n ? null : p.mirror.clubsOf(a)),
        balanceAt: p.balanceAt,
        collected: (h, t, b) => p.mirrorClient.readContract({ address: p.contracts.pass, abi: COLLECTED, functionName: "collected", args: [h, t, b] }),
        symbol,
        sign: p.receiptSign,
        domain: { chainId: p.contracts.chainId, verifyingContract: p.contracts.pass },
      },
      receipt,
      address,
      (p.nowS ?? (() => Math.floor(Date.now() / 1000)))(),
      token,
    );
    return v.pass ? v.receipts : null;
  };
  return {
    ...base,
    relay: r,
    store: p.store,
    eligible,
    vouchers,
    info: {
      chainId: p.signIn.chainId,
      rpc: p.signIn.rpc,
      agent: p.contracts.agent,
      pass: p.contracts.pass,
      dataSuffix: "0x",
      maxTokens: limits.pass.max_tokens,
      network: { chainId: p.contracts.chainId, explorer: p.contracts.explorer },
    },
  };
}

/** Production: null (relay off) unless sepolia.json has both contracts and the key in the environment is its attester. */
export function sepoliaParts(o: {
  key: string | undefined;
  store: RelayStore;
  db: Db;
  mainnet: PublicClient;
  mainnetChainId: number;
  mainnetRpc: string;
  candidates: () => Candidate[];
  balanceAt: RelayParts["balanceAt"];
}): RelayParts | { off: string } {
  const c = loadConfig<SepoliaConfig>("sepolia");
  if (!c.agent || !c.pass) return { off: "contracts_missing" };
  if (!o.key || !/^0x[0-9a-fA-F]{64}$/.test(o.key)) return { off: "key_missing" };
  const account = privateKeyToAccount(o.key as Hex);
  if (account.address.toLowerCase() !== c.attester.toLowerCase()) return { off: "key_not_attester" };
  const client = createPublicClient({ transport: http(c.rpc, { retryCount: 1, timeout: 15_000 }) });
  const wallet = createWalletClient({ account, transport: http(c.rpc, { retryCount: 0, timeout: 15_000 }) });
  return {
    contracts: { chainId: c.chainId, agent: c.agent, pass: c.pass, explorer: c.explorer },
    signIn: { chainId: o.mainnetChainId, rpc: o.mainnetRpc },
    store: o.store,
    mirror: mirrorReads(client, c.agent, c.pass),
    mirrorClient: client,
    mainnet: { ...mainnetReads(o.mainnet), chainId: o.mainnetChainId },
    sign: keyGrantSigner(o.key as Hex),
    receiptSign: keySigner(o.key as Hex),
    send: relaySender({ client, wallet, account, pass: c.pass, suffix: c.builderSuffix }),
    projectWallets: c.projectWallets.map((w) => w.address),
    candidates: o.candidates,
    balanceAt: o.balanceAt,
    db: o.db,
  };
}

