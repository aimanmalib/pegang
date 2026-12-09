// Wiring for receipts: limits from limits.json, collected() reads on the pass contract, symbols from the engine database,
// and the local anvil variant (one sample distribution per mock token, signed by anvil's unlocked attester account).
import { createPublicClient, createWalletClient, http, parseAbi, type PublicClient } from "viem";
import { loadConfig } from "../config.js";
import { insertChanges, type Db } from "../engine/db.js";
import { WAD } from "../engine/position.js";
import type { Hex } from "../engine/types.js";
import { PASS_ABI, type PassContracts } from "../pass/chain.js";
import type { Candidate } from "../pass/view.js";
import { symbolMap } from "../web/read.js";
import { rpcSigner, type ReceiptSigner } from "./voucher.js";
import type { ReceiptDeps, ReceiptLimits } from "./vouchers.js";

export const receiptLimits = () => loadConfig<{ receipt: ReceiptLimits }>("limits").receipt;

export function chainCollected(client: PublicClient, pass: Hex): ReceiptDeps["collected"] {
  return (holder, token, updateBlock) => client.readContract({ address: pass, abi: PASS_ABI, functionName: "collected", args: [holder, token, updateBlock] });
}

export function dbSymbols(db: Db): ReceiptDeps["symbol"] {
  return (token) => symbolMap(db)[token.toLowerCase()]?.symbol ?? token;
}

export function receiptDeps(o: {
  db: Db;
  client: PublicClient;
  contracts: PassContracts;
  clubs: ReceiptDeps["clubs"];
  balanceAt: ReceiptDeps["balanceAt"];
  sign: ReceiptSigner;
  symbol?: ReceiptDeps["symbol"];
}): ReceiptDeps {
  return {
    clubs: o.clubs,
    balanceAt: o.balanceAt,
    collected: chainCollected(o.client, o.contracts.pass),
    symbol: o.symbol ?? dbSymbols(o.db),
    sign: o.sign,
    domain: { chainId: o.contracts.chainId, verifyingContract: o.contracts.pass },
  };
}

const AGENT = parseAbi(["function attester() view returns (address)"]);
const ERC20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);

/** Browser tests on anvil: a +0.05% distribution on every mock token at the current block (balances were set earlier). */
export async function localReceipts(db: Db, local: { contracts: PassContracts; candidates: Candidate[] }, clubs: ReceiptDeps["clubs"]): Promise<ReceiptDeps> {
  const client = createPublicClient({ transport: http(local.contracts.rpc) });
  const block = await client.getBlockNumber();
  const now = Math.floor(Date.now() / 1000);
  const after = (WAD * 10005n) / 10000n;
  insertChanges(db, local.candidates.map((c) => ({ token: c.address, block, timestamp: now, before: WAD, after, kind: "distribution" as const, logVerified: true, announcedBlock: block })));
  const attester = await client.readContract({ address: local.contracts.agent, abi: AGENT, functionName: "attester" });
  const wallet = createWalletClient({ transport: http(local.contracts.rpc) });
  const symbols = new Map(local.candidates.map((c) => [c.address.toLowerCase(), c.symbol]));
  return receiptDeps({
    db,
    client,
    contracts: local.contracts,
    clubs,
    balanceAt: (w, t, b) => client.readContract({ address: t, abi: ERC20, functionName: "balanceOf", args: [w], blockNumber: b }),
    sign: rpcSigner(wallet, attester),
    symbol: (t) => symbols.get(t.toLowerCase()) ?? t,
  });
}
