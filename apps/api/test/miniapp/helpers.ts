// Test keys and signers for the mini app notification tests (J2m): an Ed25519 app key that signs JSON Farcaster Signatures
// and an RSA key that signs Quick Auth style JWTs. Generated per run; nothing here is a real account.
import { generateKeyPairSync, sign } from "node:crypto";

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");

export function appKey() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const key = `0x${raw.toString("hex")}` as `0x${string}`;
  const event = (fid: number, payload: unknown, k: string = key) => {
    const header = b64({ fid, type: "app_key", key: k });
    const p = b64(payload);
    return { header, payload: p, signature: sign(null, Buffer.from(`${header}.${p}`), privateKey).toString("base64url") };
  };
  return { key, event };
}

export function issuer(kid = "k1") {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid };
  const jwt = (claims: Record<string, unknown>, head: Record<string, unknown> = { alg: "RS256", kid, typ: "JWT" }) => {
    const h = b64(head);
    const p = b64(claims);
    return `${h}.${p}.${sign("sha256", Buffer.from(`${h}.${p}`), privateKey).toString("base64url")}`;
  };
  return { jwks: async () => [jwk], jwt };
}
