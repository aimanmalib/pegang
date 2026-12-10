// Mini app ready call (J2g, ADR 0057): the SDK is loaded only while /api/meta says the mini app is on, ready() runs only inside a
// mini app host, and only once.
import { beforeEach, describe, expect, it, vi } from "vitest";

const sdk = { isInMiniApp: vi.fn(async () => true), actions: { ready: vi.fn(async () => undefined) } };
vi.mock("@farcaster/miniapp-sdk", () => ({ sdk }));

const load = async () => {
  vi.resetModules();
  return (await import("../src/miniapp")).miniappReady;
};
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("miniappReady", () => {
  beforeEach(() => {
    sdk.isInMiniApp.mockClear();
    sdk.actions.ready.mockClear();
  });

  it("does nothing while the flag is off or unknown", async () => {
    const ready = await load();
    ready(false);
    ready(undefined);
    await settle();
    expect(sdk.isInMiniApp).not.toHaveBeenCalled();
    expect(sdk.actions.ready).not.toHaveBeenCalled();
  });

  it("calls ready() once inside a mini app host", async () => {
    const ready = await load();
    ready(true);
    ready(true);
    await settle();
    await settle();
    expect(sdk.actions.ready).toHaveBeenCalledTimes(1);
  });

  it("does not call ready() outside a host", async () => {
    sdk.isInMiniApp.mockResolvedValueOnce(false);
    const ready = await load();
    ready(true);
    await settle();
    await settle();
    expect(sdk.isInMiniApp).toHaveBeenCalledTimes(1);
    expect(sdk.actions.ready).not.toHaveBeenCalled();
  });
});
