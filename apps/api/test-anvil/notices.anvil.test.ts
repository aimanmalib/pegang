// Onchain agent notices (SP4b) against the real mirror PegangAgent on anvil (scripts/anvil-local.sh with PEGANG_MIRROR=1):
// one transaction per new notice with the builder-code suffix, a notice recorded before the switch is never sent, a crash
// after the node mined the post is reconciled from the Notice log instead of posted twice, and the read-only audit
// script (scripts/chain/audit-sepolia.mjs) finds uniqueUri == notices on the same chain.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, http, parseAbi } from "viem";
import { beforeAll, describe, expect, it } from "vitest";
import { noticeCycle, type NoticePoster, type NoticeSettings } from "../src/agent/cycle.js";
import { noticePoster } from "../src/agent/post.js";
import { openIntents } from "../src/agent/sends.js";
import { latestNotices, noticeById } from "../src/agent/store.js";
import { loadConfig } from "../src/config.js";
import { upsertTokens } from "../src/engine/db.js";
import type { Hex } from "../src/engine/types.js";
import { localChain } from "../src/pass/local.js";
import { builderSuffix } from "../src/pass/view.js";
import { WAD, freshDb, readToken, row } from "../test/agent/fixture.js";

const RPC = process.env.PEGANG_ANVIL_RPC as string;
const client = createPublicClient({ transport: http(RPC) });
const wallet = createWalletClient({ transport: http(RPC) });
const SUFFIX = builderSuffix(loadConfig<{ builderCode: { code: string } }>("mainnet").builderCode.code);
const AUDIT = fileURLToPath(new URL("../../../scripts/chain/audit-sepolia.mjs", import.meta.url));
const T0 = new Date("2026-12-08T00:00:00Z");
const at = (min: number) => new Date(T0.getTime() + min * 60_000);
const OFF: NoticeSettings = { onchain: false, perDay: 20, attesterMinNotices: 1, publicUrl: "https://example.test", fromId: 0, reconcileGraceS: 600 };

let agent: Hex;
let pass: Hex;
let tokens: Hex[];
let poster: NoticePoster;

beforeAll(async () => {
  if (!RPC || !process.env.PEGANG_ANVIL_JSON) throw new Error("run through scripts/anvil-local.sh with PEGANG_MIRROR=1");
  const local = await localChain();
  if (!local) throw new Error("no local chain");
  agent = local.contracts.agent;
  pass = local.contracts.pass;
  tokens = local.candidates.map((c) => c.address);
  const attester = await client.readContract({ address: agent, abi: parseAbi(["function attester() view returns (address)"]), functionName: "attester" });
  poster = noticePoster({ client, wallet, account: attester, chainId: await client.getChainId(), agent, suffix: SUFFIX, deployBlock: 0n, pageBlocks: 50n, marginBlocks: 5n, postGas: 80_000n, confirmTimeoutMs: 15_000 });
});

describe("onchain notices on anvil (mirror agent)", () => {
  it("posts each new notice once with the suffix, never an older one, and reconciles a crash from the log", async () => {
    const [t0, t1, t2] = tokens as [Hex, Hex, Hex];
    const db = freshDb();
    readToken(db, t0, "NVDAc", 100n, WAD);
    await noticeCycle(db, OFF, T0, null);
    // Recorded while the switch is off: stays off chain for good.
    readToken(db, t1, "AAPLc", 100n, WAD);
    const old = (await noticeCycle(db, OFF, at(1), null)).recorded;
    expect(old).toHaveLength(1);
    const on: NoticeSettings = { ...OFF, onchain: true, fromId: old[0]! + 1 };

    // The node mines the post, then the process dies before it saves the txid.
    let crash = true;
    const crashing: NoticePoster = {
      ...poster,
      post: async (...a) => {
        const r = await poster.post(...a);
        if (crash) throw new Error("crash after mined");
        return r;
      },
    };
    readToken(db, t2, "TSLAc", 100n, WAD);
    await expect(noticeCycle(db, on, at(2), crashing)).rejects.toThrow("crash after mined");
    expect(openIntents(db)).toHaveLength(1);
    crash = false;
    const r = await noticeCycle(db, on, at(3), crashing);
    expect(r.reconciled).toHaveLength(1);
    expect(r.posted).toEqual([]);

    upsertTokens(db, [row(t0, "NVDAc", "transfer")], at(4).toISOString());
    const r2 = await noticeCycle(db, on, at(4), poster);
    expect(r2.posted).toHaveLength(1);
    expect((await noticeCycle(db, on, at(5), poster)).posted).toEqual([]);

    const posted = latestNotices(db, 10).filter((n) => n.status === "posted");
    expect(posted.map((n) => n.id).sort()).toEqual([...r.reconciled, ...r2.posted].sort());
    for (const n of posted) {
      expect(n.chainId).toBe(31337);
      expect((await client.getTransaction({ hash: n.txHash! })).input.toLowerCase().endsWith(SUFFIX.slice(2).toLowerCase())).toBe(true);
    }
    expect(noticeById(db, old[0]!)?.status).toBe("offchain");
    expect(await poster.findNotice(t1, 1, `https://example.test/n/${old[0]}.json`, null)).toBeNull();

    const audit = JSON.parse(execFileSync(process.execPath, [AUDIT, "--json", "--rpc", RPC, "--agent", agent, "--pass", pass, "--from-block", "0", "--page", "50", "--project", ""], { encoding: "utf8" })) as Record<string, number>;
    expect(audit).toMatchObject({ chainId: 31337, notices: posted.length, uniqueUri: posted.length, uniqueHash: posted.length });
  });
});
