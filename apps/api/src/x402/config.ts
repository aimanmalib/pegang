// Optional x402 payment past the free limit (J2j, ADR 0064): values from limits.json x402 and texts from content/api/x402.json.
// Testnet only: the schema accepts Base Sepolia and testnet true and nothing else, so real money needs a code change and a new ADR.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { loadConfig } from "../config.js";
import { contentDir } from "../v1/docs.js";

const schema = z
  .object({
    $comment: z.string().optional(),
    network: z.literal("eip155:84532"),
    networkName: z.string().min(2),
    testnet: z.literal(true),
    asset: z.literal("USDC"),
    priceUsd: z.number().positive().max(1),
    payTo: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
    facilitatorUrl: z.url(),
    maxTimeoutS: z.number().int().min(10).max(600),
  })
  .strict();
export type X402Config = z.infer<typeof schema>;

export interface X402Texts {
  description: string;
  unpaid: string;
  skillOff: string;
  skillOn: string;
}

export const parseX402Config = (raw: unknown): X402Config => schema.parse(raw);
export const x402Config = (): X402Config =>
  parseX402Config(loadConfig<{ x402: unknown }>("limits").x402);
export const x402Texts = (dir = contentDir()): X402Texts =>
  JSON.parse(readFileSync(join(dir, "api", "x402.json"), "utf8")) as X402Texts;

/** Fills {name} slots in a text from content/api/x402.json. */
export const fillX402 = (
  t: string,
  v: { free: number; usd: number; network: string },
): string =>
  t.replace(/\{(free|usd|network)\}/g, (_m, k: "free" | "usd" | "network") =>
    String(v[k]),
  );
