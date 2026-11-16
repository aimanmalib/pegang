// Club page data (PRD 4.8): GET /api/c/<symbol>. Club size from clubSize(token) on PegangPass minus the project's internal
// wallets, the latest members still in the club, the GeckoTerminal holder count with its time, the share of holders in
// the club, and the token's latest notices. Without contracts the answer says live: false and keeps the token data.
import type { FastifyInstance } from "fastify";
import { hasNoticeTables, noticesForToken } from "../agent/store.js";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";
import type { PassReader } from "../pass/chain.js";
import { noticeTitle, noticeView, type NoticeText } from "../web/notices.js";
import { symbolMap } from "../web/read.js";
import type { RecentJoins } from "./chain.js";
import type { HolderCounts } from "./holders.js";

export interface ClubLimits {
  notices_max: number;
}

export interface ClubDeps {
  db: Db;
  reader: PassReader | null;
  joins: RecentJoins | null;
  holders: HolderCounts;
  internal: Hex[];
  limits: ClubLimits;
  publicUrl: string;
  explorer: string;
  noticeText: NoticeText;
}

async function clubSize(reader: PassReader, token: Hex, internal: Hex[]) {
  const [totals, ...own] = await Promise.all([reader.totals([token]), ...internal.map((w) => reader.holder(w))]);
  const t = token.toLowerCase();
  const internalIn = own.filter((h) => h.id !== 0n && h.clubs.some((c) => c.toLowerCase() === t)).length;
  return { block: totals.block.toString(), size: Math.max(0, Number(totals.clubSizes[0] ?? 0n) - internalIn), internalIn };
}

export function registerClubRoutes(app: FastifyInstance, d: ClubDeps): void {
  app.get<{ Params: { symbol: string } }>("/api/c/:symbol", async (req, reply) => {
    reply.header("cache-control", "no-store");
    const want = req.params.symbol.toLowerCase();
    const hit = Object.entries(symbolMap(d.db)).find(([, s]) => s.symbol.toLowerCase() === want);
    if (!hit) return reply.code(404).send({ error: "unknown_token" });
    const [address, { symbol, name }] = hit as [Hex, { symbol: string; name: string }];
    const [size, joins, holders] = await Promise.all([
      d.reader ? clubSize(d.reader, address, d.internal).catch(() => null) : null,
      d.joins ? d.joins(address, d.internal) : null,
      d.holders(address),
    ]);
    const notices = hasNoticeTables(d.db) ? noticesForToken(d.db, address, d.limits.notices_max) : [];
    return {
      symbol,
      name,
      address,
      live: d.reader !== null,
      size,
      members: joins ? { block: joins.block.toString(), list: joins.members.map((m) => ({ address: m.address, block: m.block.toString() })) } : null,
      holders,
      share: size && holders && holders.count > 0 ? size.size / holders.count : null,
      notices: notices.map((n) => ({ ...noticeView(n, d), title: noticeTitle(n, d.noticeText) })),
    };
  });
}
