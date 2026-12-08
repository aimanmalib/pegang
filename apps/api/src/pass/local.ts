// Local chain for browser tests: reads contracts/cache/local/anvil.json written by scripts/anvil-local.sh and the mock
// tokens' symbols. Only the preview server uses this; production reads config/mainnet.json.
import { readFileSync } from "node:fs";
import { createPublicClient, http, parseAbi } from "viem";
import type { Hex } from "../engine/types.js";
import type { PassContracts } from "./chain.js";
import type { Candidate } from "./view.js";

export async function localChain(env = process.env): Promise<{ contracts: PassContracts; candidates: Candidate[]; mirror: boolean } | undefined> {
  const file = env.PEGANG_ANVIL_JSON;
  const rpc = env.PEGANG_ANVIL_RPC;
  if (!file || !rpc) return undefined;
  const j = JSON.parse(readFileSync(file, "utf8")) as { agent: Hex; pass: Hex; chainId: number; tokens: Hex[]; mirror?: boolean };
  const client = createPublicClient({ transport: http(rpc) });
  const abi = parseAbi(["function symbol() view returns (string)"]);
  const candidates = await Promise.all(
    j.tokens.map(async (t) => ({ address: t.toLowerCase() as Hex, symbol: await client.readContract({ address: t, abi, functionName: "symbol" }) })),
  );
  return { contracts: { chainId: j.chainId, agent: j.agent, pass: j.pass, rpc }, candidates, mirror: j.mirror === true };
}
