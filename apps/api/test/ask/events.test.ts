// Tanya Pegang token_events (P17): the SNDKc 1 -> 8 change reaches the model as plain sentences, never as the engine's
// field or column names, so an answer about SNDKc cannot repeat them.
import { describe, expect, it } from "vitest";
import { answerQuestion } from "../../src/ask/answer.js";
import { logSentence, tokenEvents } from "../../src/ask/events.js";
import type { Chat, ChatMessage } from "../../src/ask/llm.js";
import { answerDeps, askConfig } from "../../src/ask/setup.js";
import { loadMessages } from "../../src/config.js";
import { openDb, saveBootstrap, upsertTokens } from "../../src/engine/db.js";
import type { Hex } from "../../src/engine/types.js";

const TOKEN = "0xb200000000000000000000397293cb8cda9a10c5" as Hex;
const WAD = 10n ** 18n;
const INTERNAL = /logVerified|log_verified|announcedBlock|announced_block|log_search/;
const en = (loadMessages("en") as { token: { verified: string; unverified: string; announcedAt: string } }).token;

function seeded(announcedBlock: bigint | null) {
  const db = openDb(":memory:");
  upsertTokens(
    db,
    [{ address: TOKEN, symbol: "SNDKc", name: "Fixture Corp", decimals: 8, first_mint_date: null, api_multiplier: null, nav_price: null, nav_price_updated_at: null, paused_features: null, monitored: 1 }],
    "2026-12-09T00:00:00Z",
  );
  const change = { token: TOKEN, block: 59_802_122n, timestamp: 1795150800, before: WAD, after: 8n * WAD, kind: "ratio" as const, logVerified: announcedBlock !== null, announcedBlock };
  saveBootstrap(db, TOKEN, 59_000_000n, 60_000_000n, [change]);
  return db;
}

describe("token_events log sentence", () => {
  it("names the announcement block of the matched SNDKc change in plain words", () => {
    const v = JSON.stringify(tokenEvents(seeded(59_674_150n), "SNDKc", 1_800_000_000, 5));
    expect(v).not.toMatch(INTERNAL);
    expect(v).toContain(`${en.verified} ${en.announcedAt} 59674150`);
  });

  it("says the multiplier was read on its block when no log matched", () => {
    const v = JSON.stringify(tokenEvents(seeded(null), "SNDKc", 1_800_000_000, 5));
    expect(v).not.toMatch(INTERNAL);
    expect(v).toContain(en.unverified.replace("{block}", "59802122"));
    expect(en.unverified).toBe("Multiplier read on block {block}; announcement log not yet matched");
  });

  it("an immediate change (log in its own block) gets the matched sentence alone", () => {
    const c = { block: "5", timestamp: 1, before: "1", after: "2", kind: "distribution" as const, logVerified: true, announcedBlock: "5" };
    expect(logSentence(c, en)).toBe(en.verified);
  });

  it("an SNDKc answer that quotes the tool result word for word carries no internal field name", async () => {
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
    expect(a.answer).not.toMatch(INTERNAL);
  });
});
