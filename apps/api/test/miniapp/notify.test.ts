import { describe, expect, it } from "vitest";
import type { NoticeRow } from "../../src/agent/store.js";
import { hostAllowed, notifyOnce, type SendResult } from "../../src/miniapp/notify.js";
import { MiniappStore, openMiniappDb } from "../../src/miniapp/store.js";

const NVDA = "0x00000000000000000000000000000000000000aa";
const AAPL = "0x00000000000000000000000000000000000000bb";
const URL_ = "https://api.farcaster.xyz/v1/frame-notifications";
const text = { feedTitle: "f", feedDescription: "d", item: "{symbol}: {kind}", kinds: { "1": "new token minted", "3": "multiplier changed" } };
const limits = { kinds: [3], per_fid_per_day: 1, title_max: 32, body_max: 128, tokens_per_request: 100, send_timeout_ms: 1000 };

const notice = (id: number, token: string, symbol: string, kind: number): NoticeRow =>
  ({ id, token, kind, ref: "r", symbol, body: "{}", dataHash: "0x00", createdAt: "2027-01-01T00:00:00Z", status: "posted", txHash: null, onchainId: null, postedAt: null, chainId: null }) as NoticeRow;

function world(notices: NoticeRow[], reply: (tokens: string[]) => SendResult | null) {
  const store = new MiniappStore(openMiniappDb(":memory:"));
  const posts: { url: string; body: Record<string, unknown> }[] = [];
  const d = {
    store,
    since: (id: number) => notices.filter((n) => n.id > id),
    latestId: () => 1,
    post: async (url: string, body: Record<string, unknown>) => (posts.push({ url, body }), reply(body.tokens as string[])),
    allowed: hostAllowed(["farcaster.xyz"]),
    limits,
    text,
    title: "Pegang: {symbol}",
    publicUrl: "https://pegang.example",
    now: () => new Date("2027-01-01T12:00:00Z"),
  };
  return { store, posts, d };
}

describe("mini app notifications (J2m)", () => {
  it("first pass only records the newest notice, so nothing old is sent", async () => {
    const w = world([notice(1, NVDA, "NVDAc", 3)], () => null);
    expect(await notifyOnce(w.d)).toEqual({ sent: 0, notices: 0 });
    expect(w.store.cursor()).toBe(1);
    expect(w.posts).toHaveLength(0);
  });

  it("sends one notification per new notice to fids that follow its token, with a fixed notificationId", async () => {
    const all = (tokens: string[]) => ({ successfulTokens: tokens, invalidTokens: [], rateLimitedTokens: [] });
    const w = world([notice(2, NVDA, "NVDAc", 3), notice(3, AAPL, "AAPLc", 3), notice(4, NVDA, "NVDAc", 1)], all);
    w.store.setCursor(1);
    w.store.saveToken(5, "0xk", URL_, "tok-5", "t");
    w.store.saveToken(6, "0xk", URL_, "tok-6", "t");
    w.store.setFollow(5, NVDA, true, 10);
    expect(await notifyOnce(w.d)).toEqual({ sent: 1, notices: 3 });
    expect(w.posts).toEqual([
      { url: URL_, body: { notificationId: "pegang-notice-2", title: "Pegang: NVDAc", body: "NVDAc: multiplier changed", targetUrl: "https://pegang.example/t/NVDAc", tokens: ["tok-5"] } },
    ]);
    expect(w.store.cursor()).toBe(4);
  });

  it("deletes tokens the host reports invalid and stops at the daily cap", async () => {
    const w = world([notice(2, NVDA, "NVDAc", 3), notice(3, NVDA, "NVDAc", 3)], (t) => ({ successfulTokens: t.filter((x) => x === "tok-5"), invalidTokens: t.filter((x) => x === "tok-6"), rateLimitedTokens: [] }));
    w.store.setCursor(1);
    w.store.saveToken(5, "0xk", URL_, "tok-5", "t");
    w.store.saveToken(6, "0xk", URL_, "tok-6", "t");
    w.store.setFollow(5, NVDA, true, 10);
    w.store.setFollow(6, NVDA, true, 10);
    expect((await notifyOnce(w.d)).sent).toBe(1);
    expect(w.store.hasToken(6)).toBe(false);
    expect(w.posts).toHaveLength(1);
  });

  it("never posts to a URL outside the allowed hosts", async () => {
    const w = world([notice(2, NVDA, "NVDAc", 3)], () => null);
    w.store.setCursor(1);
    w.store.saveToken(5, "0xk", "https://evil.example/n", "tok-5", "t");
    w.store.setFollow(5, NVDA, true, 10);
    await notifyOnce(w.d);
    expect(w.posts).toHaveLength(0);
    const ok = hostAllowed(["farcaster.xyz"]);
    expect(ok("https://api.farcaster.xyz/x")).toBe(true);
    expect(ok("https://farcaster.xyz.evil.example/x")).toBe(false);
    expect(ok("https://api.farcaster.xyz:8443/x")).toBe(false);
    expect(ok("http://api.farcaster.xyz/x")).toBe(false);
  });
});
