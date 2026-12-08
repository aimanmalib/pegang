// Base Sepolia (testnet) routes (SP5): /v1/stats carries the `sepolia` object when configured (and nothing when not),
// and the mirror pass metadata at /api/pass/sepolia/<id> answers with the testnet label, 404 for an id never issued.
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { loadConfig, loadMessages } from "../../src/config.js";
import type { Hex } from "../../src/engine/types.js";
import { registerPassRoutes, type PassLimits } from "../../src/pass/routes.js";
import { registerSepoliaMetadata } from "../../src/sepolia/metadata.js";
import type { SepoliaStats } from "../../src/web/stats-types.js";

const OWNER = "0x00000000000000000000000000000000000000a1" as Hex;
const PASS = "0x00000000000000000000000000000000000000c2" as Hex;
const limits = loadConfig<{ pass: PassLimits }>("limits").pass;
const SEP = { chainId: 84532, network: "base-sepolia", distinctUsers: 3, agentNotices: 5 } as unknown as SepoliaStats;

function passApp(sepolia?: () => SepoliaStats) {
  const app = Fastify();
  registerPassRoutes(app, {
    reader: null,
    candidates: () => [],
    dividendEvents: () => 0,
    internal: [],
    builderCode: "bc_odn9ipy6",
    limits,
    publicUrl: "https://example.test",
    cardText: {} as never,
    mintAllowed: () => false,
    sepolia,
  });
  return app;
}

describe("/v1/stats sepolia", () => {
  it("is present with chain 84532 when configured and absent when not", async () => {
    expect(((await passApp(() => SEP).inject("/v1/stats")).json() as { sepolia: SepoliaStats }).sepolia).toMatchObject({ chainId: 84532, distinctUsers: 3, agentNotices: 5 });
    expect((await passApp().inject("/v1/stats")).json()).toEqual({ live: false });
  });
});

describe("/api/pass/sepolia metadata", () => {
  const client = {
    readContract: async ({ functionName, args }: { functionName: string; args: [bigint | Hex] }) => {
      if (functionName === "ownerOf") {
        if (args[0] !== 1n) throw new Error("ERC721NonexistentToken");
        return OWNER;
      }
      return ["0x00000000000000000000000000000000000000b1", "0x00000000000000000000000000000000000000b2"];
    },
  };
  const app = Fastify();
  registerSepoliaMetadata(app, { client: client as never, pass: PASS, explorer: "https://sep.example", publicUrl: "https://example.test", imagePath: "/og/site.png", cacheS: 60 });
  const text = (loadMessages("en") as { passMeta: { networkValue: string } }).passMeta;

  it("serves tokenURI with and without .json, labelled testnet, linked to the explorer", async () => {
    for (const url of ["/api/pass/sepolia/1", "/api/pass/sepolia/1.json"]) {
      const r = await app.inject(url);
      expect(r.statusCode).toBe(200);
      const m = r.json() as { name: string; image: string; external_url: string; attributes: { value: unknown }[] };
      expect(m.name).toContain("#1");
      expect(m.name).toContain("testnet");
      expect(m.image).toBe("https://example.test/og/site.png");
      expect(m.external_url).toBe(`https://sep.example/token/${PASS}/instance/1`);
      expect(m.attributes.map((a) => a.value)).toEqual([text.networkValue, 2]);
    }
  });

  it("answers 404 for an id never issued or a bad file, and serves contract.json", async () => {
    expect((await app.inject("/api/pass/sepolia/2")).statusCode).toBe(404);
    expect((await app.inject("/api/pass/sepolia/x.json")).statusCode).toBe(404);
    const c = (await app.inject("/api/pass/sepolia/contract.json")).json() as { name: string };
    expect(c.name).toContain("testnet");
  });
});
