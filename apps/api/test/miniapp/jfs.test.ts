import { describe, expect, it } from "vitest";
import { parseEvent, verifyEvent } from "../../src/miniapp/jfs.js";
import { appKey } from "./helpers.js";

const added = { event: "miniapp_added", notificationDetails: { url: "https://api.farcaster.xyz/v1/frame-notifications", token: "tok-1" } };
const yes = async () => true;

describe("mini app event signatures (J2m)", () => {
  it("accepts a correctly signed event whose app key the registry lists for the fid", async () => {
    const k = appKey();
    const seen: unknown[] = [];
    const v = await verifyEvent(k.event(42, added), async (fid, key) => (seen.push([fid, key]), true));
    expect(v).toEqual({ ok: true, fid: 42, appKey: k.key, event: added });
    expect(seen).toEqual([[42, k.key]]);
  });

  it("refuses a payload changed after signing, without asking the registry", async () => {
    const k = appKey();
    const body = k.event(42, added);
    const forged = { ...body, payload: Buffer.from(JSON.stringify({ ...added, notificationDetails: { url: "https://evil.example/x", token: "t" } })).toString("base64url") };
    let asked = false;
    expect(await verifyEvent(forged, async () => ((asked = true), true))).toEqual({ ok: false, reason: "signature" });
    expect(asked).toBe(false);
  });

  it("refuses a signature by another key than the header names", async () => {
    const a = appKey();
    const b = appKey();
    expect(await verifyEvent(a.event(7, added, b.key), yes)).toEqual({ ok: false, reason: "signature" });
  });

  it("refuses a valid signature whose key is not active for that fid", async () => {
    const k = appKey();
    expect(await verifyEvent(k.event(7, added), async () => false)).toEqual({ ok: false, reason: "app_key" });
  });

  it("refuses malformed bodies and headers", async () => {
    const k = appKey();
    expect((await verifyEvent(null, yes)).ok).toBe(false);
    expect(await verifyEvent({ header: "a", payload: "b" }, yes)).toEqual({ ok: false, reason: "body" });
    expect(await verifyEvent(k.event(0, added), yes)).toEqual({ ok: false, reason: "header" });
    expect(await verifyEvent(k.event(3, { event: "something_else" }), yes)).toEqual({ ok: false, reason: "payload" });
  });

  it("reads the four events and refuses plain http notification URLs", () => {
    expect(parseEvent({ event: "miniapp_added" })).toEqual({ event: "miniapp_added" });
    expect(parseEvent({ event: "notifications_disabled" })).toEqual({ event: "notifications_disabled" });
    expect(parseEvent({ event: "miniapp_removed" })).toEqual({ event: "miniapp_removed" });
    expect(parseEvent({ event: "notifications_enabled" })).toBeNull();
    expect(parseEvent({ event: "notifications_enabled", notificationDetails: { url: "http://api.farcaster.xyz/n", token: "t" } })).toBeNull();
  });
});
