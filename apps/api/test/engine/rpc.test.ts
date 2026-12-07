// JSON-RPC client (ADR 0031): 403/429 = RpcStopError (house rule D11), a revert = RpcCallError, and one call to one host is
// bounded by limits.json rpc.timeout_ms so a hanging host hands the request to the next one.
import { describe, expect, it } from "vitest";
import { httpRpc, RpcCallError, RpcStopError } from "../../src/engine/rpc.js";

const answer = (status: number, body: unknown): typeof fetch => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

describe("httpRpc", () => {
  it("turns 403 and 429 into RpcStopError and a JSON-RPC error into RpcCallError", async () => {
    await expect(httpRpc("https://a.example", answer(429, {})).request("eth_blockNumber", [])).rejects.toBeInstanceOf(RpcStopError);
    await expect(httpRpc("https://a.example", answer(403, {})).request("eth_blockNumber", [])).rejects.toBeInstanceOf(RpcStopError);
    await expect(httpRpc("https://a.example", answer(200, { error: { code: 3, message: "reverted" } })).request("eth_call", [])).rejects.toBeInstanceOf(RpcCallError);
    await expect(httpRpc("https://a.example", answer(200, { result: "0x10" })).request("eth_blockNumber", [])).resolves.toBe("0x10");
  });

  it("gives up on a host that does not answer within the time-out", async () => {
    const hang = ((_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)))) as typeof fetch;
    const t0 = Date.now();
    await expect(httpRpc("https://a.example", hang, 50).request("eth_blockNumber", [])).rejects.toThrow();
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});
