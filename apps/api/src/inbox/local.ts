// Inbox on the local anvil chain for browser tests (preview server only): one sample multiplier-change notice per mock
// token at the current local block, so a signed-in pass holder sees briefings with real local balances.
import { createPublicClient, http, parseAbi } from "viem";
import { insertNotice, openNoticeTables } from "../agent/store.js";
import { loadConfig } from "../config.js";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import { passReader, type PassContracts } from "../pass/chain.js";
import type { Candidate } from "../pass/view.js";
import type { InboxDeps } from "./routes.js";
import { openSessionDb } from "./session.js";
import { chainVerifier, inboxDeps, passClubs } from "./setup.js";

const ERC20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const WAD = 10n ** 18n;

export async function localInbox(db: Db, local: { contracts: PassContracts; candidates: Candidate[] }, origin: string): Promise<(ip: InboxDeps["ip"]) => InboxDeps> {
  const client = createPublicClient({ transport: http(local.contracts.rpc) });
  const block = await client.getBlockNumber();
  const now = Math.floor(Date.now() / 1000);
  openNoticeTables(db);
  for (const c of local.candidates) {
    const after = (WAD * 10005n) / 10000n;
    insertNotice(db, { kind: 3, token: c.address, symbol: c.symbol, ref: `local-${block}`, before: WAD.toString(), after: after.toString(), block: block.toString(), timestamp: now, source: "chain" }, "offchain", new Date(now * 1000).toISOString());
  }
  const reader = passReader(local.contracts, loadConfig<{ pass: { cache_s: number } }>("limits").pass.cache_s, client);
  const sessionDb = openSessionDb(":memory:");
  return (ip) =>
    inboxDeps({
      db,
      sessionDb,
      origin,
      chainId: local.contracts.chainId,
      verify: chainVerifier(client),
      briefing: {
        clubs: passClubs(reader),
        balanceAt: (w: Hex, t: Hex, b: bigint | null) =>
          client.readContract({ address: t, abi: ERC20, functionName: "balanceOf", args: [w], ...(b === null ? {} : { blockNumber: b }) }),
      },
      ip,
    });
}
