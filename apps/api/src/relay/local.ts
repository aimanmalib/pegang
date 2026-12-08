// The relay on the local anvil chain (preview server and the anvil tests): mirror contracts from scripts/anvil-local.sh
// with PEGANG_MIRROR=1, mock B20 balances on the same chain standing in for Base mainnet, and anvil's unlocked attester
// account signing grants and sending transactions. No private key is read. Production wiring is relay/setup.ts.
import { createPublicClient, createWalletClient, http, parseAbi } from "viem";
import { loadConfig } from "../config.js";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import type { PassContracts } from "../pass/chain.js";
import { builderSuffix, type Candidate } from "../pass/view.js";
import { rpcSigner } from "../receipt/voucher.js";
import { mainnetReads, mirrorReads, relaySender } from "./chain.js";
import { rpcGrantSigner } from "./grants.js";
import type { RelayParts } from "./setup.js";
import { openRelayDb, RelayStore } from "./store.js";

const ERC20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const AGENT = parseAbi(["function attester() view returns (address)"]);

export async function localRelay(
  db: Db,
  local: { contracts: PassContracts; candidates: Candidate[] },
  o: { projectWallets: Hex[]; explorer?: string; nowS?: () => number },
): Promise<RelayParts> {
  const { rpc, agent, pass, chainId } = local.contracts;
  const client = createPublicClient({ transport: http(rpc), pollingInterval: 100 });
  const wallet = createWalletClient({ transport: http(rpc) });
  const attester = await client.readContract({ address: agent, abi: AGENT, functionName: "attester" });
  const code = loadConfig<{ builderCode: { code: string } }>("mainnet").builderCode.code;
  return {
    contracts: { chainId, agent, pass, explorer: o.explorer ?? "http://127.0.0.1" },
    signIn: { chainId, rpc },
    store: new RelayStore(openRelayDb(":memory:")),
    mirror: mirrorReads(client, agent, pass),
    mirrorClient: client,
    mainnet: { ...mainnetReads(client), chainId },
    sign: rpcGrantSigner(wallet, attester),
    receiptSign: rpcSigner(wallet, attester),
    send: relaySender({ client, wallet, account: attester, pass, suffix: builderSuffix(code), confirmTimeoutMs: 15_000 }),
    projectWallets: [...o.projectWallets, attester],
    candidates: () => local.candidates,
    balanceAt: (w, t, b) => client.readContract({ address: t, abi: ERC20, functionName: "balanceOf", args: [w], blockNumber: b }),
    db,
    symbol: (t) => local.candidates.find((c) => c.address.toLowerCase() === t.toLowerCase())?.symbol ?? t,
    ...(o.nowS ? { nowS: o.nowS } : {}),
  };
}
