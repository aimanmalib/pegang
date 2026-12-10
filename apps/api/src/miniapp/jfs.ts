// Mini app notification events (J2m, ADR 0067). A host posts a JSON Farcaster Signature: base64url `header`, `payload` and
// `signature`. The header names the user's fid and the Ed25519 app key the host holds for that user; the signature covers
// `${header}.${payload}`. The signature is checked here, then `keyActive` asks the Farcaster KeyRegistry (OP Mainnet, public
// RPC, keys.ts) whether that key is an active Ed25519 key of that fid. No Neynar or other keyed service is involved.
import { createPublicKey, verify } from "node:crypto";

export type MiniappEvent =
  | { event: "miniapp_added"; notificationDetails?: NotificationDetails }
  | { event: "notifications_enabled"; notificationDetails: NotificationDetails }
  | { event: "notifications_disabled" }
  | { event: "miniapp_removed" };

export interface NotificationDetails {
  url: string;
  token: string;
}

export type KeyActive = (fid: number, key: `0x${string}`) => Promise<boolean>;

export type Verified = { ok: true; fid: number; appKey: `0x${string}`; event: MiniappEvent } | { ok: false; reason: string };

/** DER prefix of an Ed25519 SubjectPublicKeyInfo; the 32 raw key bytes follow it. */
const ED25519_SPKI = Buffer.from("302a300506032b6570032100", "hex");
const B64URL = /^[A-Za-z0-9_-]+$/;
const TOKEN = /^[\x21-\x7e]{1,256}$/;

function json(s: string): unknown {
  try {
    return JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as unknown;
  } catch {
    return undefined;
  }
}

function details(v: unknown): NotificationDetails | null {
  if (typeof v !== "object" || v === null) return null;
  const { url, token } = v as Record<string, unknown>;
  if (typeof url !== "string" || typeof token !== "string" || !TOKEN.test(token)) return null;
  try {
    if (new URL(url).protocol !== "https:") return null;
  } catch {
    return null;
  }
  return { url, token };
}

/** Payload JSON to an event, or null for an unknown or malformed one. */
export function parseEvent(v: unknown): MiniappEvent | null {
  if (typeof v !== "object" || v === null) return null;
  const p = v as Record<string, unknown>;
  switch (p.event) {
    case "miniapp_added": {
      if (p.notificationDetails === undefined) return { event: "miniapp_added" };
      const d = details(p.notificationDetails);
      return d ? { event: "miniapp_added", notificationDetails: d } : null;
    }
    case "notifications_enabled": {
      const d = details(p.notificationDetails);
      return d ? { event: "notifications_enabled", notificationDetails: d } : null;
    }
    case "notifications_disabled":
    case "miniapp_removed":
      return { event: p.event };
    default:
      return null;
  }
}

/** Checks a posted event body: shape, Ed25519 signature, then the key against the registry (only after the signature holds). */
export async function verifyEvent(body: unknown, keyActive: KeyActive): Promise<Verified> {
  if (typeof body !== "object" || body === null) return { ok: false, reason: "body" };
  const { header, payload, signature } = body as Record<string, unknown>;
  if (typeof header !== "string" || typeof payload !== "string" || typeof signature !== "string") return { ok: false, reason: "body" };
  if (![header, payload, signature].every((s) => B64URL.test(s))) return { ok: false, reason: "body" };
  const h = json(header) as Record<string, unknown> | undefined;
  if (!h || h.type !== "app_key" || typeof h.fid !== "number" || !Number.isSafeInteger(h.fid) || h.fid <= 0) return { ok: false, reason: "header" };
  if (typeof h.key !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(h.key)) return { ok: false, reason: "header" };
  const key = h.key.toLowerCase() as `0x${string}`;
  const sig = Buffer.from(signature, "base64url");
  if (sig.length !== 64) return { ok: false, reason: "signature" };
  const pub = createPublicKey({ key: Buffer.concat([ED25519_SPKI, Buffer.from(key.slice(2), "hex")]), format: "der", type: "spki" });
  if (!verify(null, Buffer.from(`${header}.${payload}`, "utf8"), pub, sig)) return { ok: false, reason: "signature" };
  const event = parseEvent(json(payload));
  if (!event) return { ok: false, reason: "payload" };
  if (!(await keyActive(h.fid, key))) return { ok: false, reason: "app_key" };
  return { ok: true, fid: h.fid, appKey: key, event };
}
