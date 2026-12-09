// Tanya Pegang token_info / token_events (P17): the SNDKc 1 -> 8 change and its two notices reach the model as plain
// values and sentences, never as the engine's field, column, table, kind or source names or 1e18-scaled integers, so an
// answer about SNDKc cannot repeat them.
import { describe, expect, it } from "vitest";
import { answerQuestion } from "../../src/ask/answer.js";
import { logSentence, plainMultiplier, plainTexts, tokenEvents, tokenInfo } from "../../src/ask/events.js";
import type { Chat, ChatMessage } from "../../src/ask/llm.js";
import { answerDeps, askConfig } from "../../src/ask/setup.js";
import { insertNotice, openNoticeTables } from "../../src/agent/store.js";
import { openDb, saveBootstrap, upsertTokens } from "../../src/engine/db.js";
import type { Hex } from "../../src/engine/types.js";

const TOKEN = "0xb200000000000000000000397293cb8cda9a10c5" as Hex;
const WAD = 10n ** 18n;
const INTERNAL = /logVerified|log_verified|announcedBlock|announced_block|log_search|\bkind\b|token_events|token_info|1e18|"chain"|"source"|"\d{12,}"/;
const t = plainTexts();

function seeded(announcedBlock: bigint | null) {
  const db = openDb(":memory:");
  upsertTokens(
    db,
    [{ address: TOKEN, symbol: "SNDKc", name: "Fixture Corp", decimals: 8, first_mint_date: null, api_multiplier: null, nav_price: null, nav_price_updated_at: null, paused_features: null, monitored: 1 }],
    "2026-12-09T00:00:00Z",
  );
  const change = { token: TOKEN, block: 59_802_122n, timestamp: 1795150800, before: WAD, after: 8n * WAD, kind: "ratio" as const, logVerified: announcedBlock !== null, announcedBlock };
  saveBootstrap(db, TOKEN, 59_000_000n, 60_000_000n, [change]);
  openNoticeTables(db);
  const base = { token: TOKEN, symbol: "SNDKc", before: WAD.toString(), after: (8n * WAD).toString(), source: "chain" as const };
  insertNotice(db, { ...base, kind: 2, ref: "1795150800", block: "59675037", timestamp: 1794900000, effectiveAt: "1795150800" }, "posted", "2026-12-01T00:00:00Z");
  insertNotice(db, { ...base, kind: 3, ref: "59802122", block: "59802122", timestamp: 1795150800 }, "posted", "2026-12-04T00:00:00Z");
  return db;
}

describe("token_events plain values", () => {
  it("a scheduled SNDKc change says it took effect without a log in its block and names the announcing log's block", () => {
    const v = JSON.stringify(tokenEvents(seeded(59_674_150n), "SNDKc", 1_800_000_000, 5));
    expect(v).not.toMatch(INTERNAL);
    expect(v).toContain(t.scheduled.replace("{block}", "59802122").replace("{announced}", "59674150"));
    expect(t.scheduled).toMatch(/no multiplier log in that block/);
  });

  it("multipliers are decimals, the change type and notice kinds are sentences", () => {
    const e = tokenEvents(seeded(59_674_150n), "SNDKc", 1_800_000_000, 5)!;
    expect(e.changes[0]).toMatchObject({ multiplierBefore: "1", multiplierAfter: "8", type: t.ratio });
    expect(e.notices.map((n) => n.what)).toEqual([t.kinds["3"], t.kinds["2"]]);
    expect(e.notices[1]).toMatchObject({ multiplierBefore: "1", multiplierAfter: "8", seenAtBlock: "59675037", takesEffect: "2026-11-20T05:00:00.000Z" });
    expect(e.notices[0]).toMatchObject({ changedAtBlock: "59802122" });
    expect(plainMultiplier("1500000000000000000")).toBe("1.5");
  });

  it("token_info carries the same plain change and no raw engine field", () => {
    const v = JSON.stringify(tokenInfo(seeded(59_674_150n), "SNDKc", 1_800_000_000));
    expect(v).not.toMatch(INTERNAL);
    expect(v).toContain('"multiplierAfter":"8"');
  });

  it("says the multiplier was read on its block when no log matched", () => {
    const v = JSON.stringify(tokenEvents(seeded(null), "SNDKc", 1_800_000_000, 5));
    expect(v).not.toMatch(INTERNAL);
    expect(v).toContain(t.unverified.replace("{block}", "59802122"));
  });

  it("an immediate change (log in its own block) gets the matched sentence alone", () => {
    expect(logSentence({ block: "5", logVerified: true, announcedBlock: "5" }, t)).toBe(t.verified);
  });

  it("an SNDKc answer that quotes the tool result word for word carries no internal name and gets the page URLs", async () => {
    const replies: ChatMessage[] = [
      { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "token_events", arguments: '{"symbol":"SNDKc"}' } }] },
    ];
    const chat: Chat = async (messages) => {
      const r = replies.shift();
      if (r) return r;
      const tool = messages.filter((m) => m.role === "tool").at(-1);
      return { role: "assistant", content: `SNDKc: ${String(tool?.content ?? "")}` };
    };
    const db = seeded(59_674_150n);
    const deps = answerDeps(askConfig(), chat, { wallet: async () => ({}), token: () => null, events: (s) => tokenEvents(db, s, 1_800_000_000, 5) });
    const a = await answerQuestion(deps, "What changed for SNDKc?");
    expect(a.refused).toBeNull();
    expect(a.answer).toContain("59674150");
    expect(a.answer).toContain("/t/SNDKc");
    expect(a.answer).toMatch(/\/n\/\d+/);
    expect(a.answer).not.toMatch(INTERNAL);
  });
});
