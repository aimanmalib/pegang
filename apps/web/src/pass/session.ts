// Wallet session for the relay pages (/pass in Base Sepolia mode, the follow button): the same EIP-4361 sign-in as /inbox,
// then same-origin POSTs to the relay. The signed message is the consent record the server publishes with each grant.
import type { Config } from "@wagmi/core";
import type { Hex } from "viem";
import { CLIENT_HEADERS } from "../api";
import { signText } from "./wallet";

export const send = (method: string, url: string, body?: unknown) =>
  fetch(url, { method, headers: body === undefined ? { ...CLIENT_HEADERS } : { ...CLIENT_HEADERS, "content-type": "application/json" }, body: body === undefined ? null : JSON.stringify(body) });

export async function sessionAddress(): Promise<string | null> {
  const r = await fetch("/api/session");
  return r.ok ? ((await r.json()) as { address: string | null }).address : null;
}

/** Signs in `account`; throws "limited" or "failed" (or the wallet's own rejection). */
export async function signInWith(config: Config, account: Hex): Promise<void> {
  const n = await send("POST", "/api/session/nonce", { address: account });
  if (n.status === 429) throw new Error("limited");
  if (!n.ok) throw new Error("failed");
  const { message } = (await n.json()) as { message: string };
  const signature = await signText(config, account, message);
  const r = await send("POST", "/api/session", { message, signature });
  if (!r.ok) throw new Error("failed");
}

export interface RelayConfig {
  live: true;
  mode: "sepolia";
  chainId: number;
  rpc: string;
  agent: Hex;
  pass: Hex;
  dataSuffix: Hex;
  maxTokens: number;
  mintAllowed: boolean;
  network: { chainId: number; explorer: string };
}

export type RelayAnswer = { ok: true; status: "sent" | "existing"; txid: Hex | null; consent: Hex | null; passId?: string } | { ok: false; error: string; token?: string };

export async function relayPost(url: string, body: unknown): Promise<RelayAnswer> {
  const r = await send("POST", url, body);
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (r.ok) return { ...(j as object), ok: true } as RelayAnswer;
  return { ok: false, error: typeof j.error === "string" ? j.error : "failed", ...(typeof j.token === "string" ? { token: j.token } : {}) };
}

/** The message key for a relay error. */
export function relayProblem(error: string): "noBalance" | "projectWallet" | "limited" | "failed" {
  return error === "no_balance" ? "noBalance" : error === "project_wallet" ? "projectWallet" : error === "limited" ? "limited" : "failed";
}
