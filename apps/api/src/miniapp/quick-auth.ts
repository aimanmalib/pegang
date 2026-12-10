// Farcaster Quick Auth tokens (J2m, ADR 0067): the mini app asks its host for a JWT whose `sub` is the user's fid; the server
// checks it against the issuer's public JWKS (config/miniapp.json notify.quick_auth.origin + /.well-known/jwks.json, no key or
// account). RS256 only; `iss` must be the issuer, `aud` this site's host name, `exp` in the future.
import { createPublicKey, verify, type JsonWebKey } from "node:crypto";

export type Jwks = () => Promise<JsonWebKey[]>;

export function cachedJwks(url: string, cacheS: number, fetchFn: typeof fetch = fetch, nowS: () => number = () => Math.floor(Date.now() / 1000)): Jwks {
  let keys: JsonWebKey[] | null = null;
  let until = 0;
  return async () => {
    if (keys && until > nowS()) return keys;
    const r = await fetchFn(url, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`jwks ${r.status}`);
    const body = (await r.json()) as { keys?: JsonWebKey[] };
    keys = Array.isArray(body.keys) ? body.keys : [];
    until = nowS() + cacheS;
    return keys;
  };
}

function part(s: string | undefined): Record<string, unknown> | null {
  if (!s) return null;
  try {
    const v = JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as unknown;
    return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The fid in a valid token, or null. A JWKS that cannot be fetched throws (the caller answers 503). */
export async function quickAuthFid(token: string, o: { issuer: string; domain: string; jwks: Jwks; nowS?: () => number }): Promise<number | null> {
  const [h, p, s] = token.split(".");
  if (token.split(".").length !== 3 || !s) return null;
  const head = part(h);
  const claims = part(p);
  if (!head || !claims || head.alg !== "RS256") return null;
  const jwk = (await o.jwks()).find((k) => (k as { kid?: string }).kid === head.kid && k.kty === "RSA");
  if (!jwk) return null;
  const ok = verify("sha256", Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(s, "base64url"));
  if (!ok) return null;
  const now = (o.nowS ?? (() => Math.floor(Date.now() / 1000)))();
  const aud = claims.aud;
  if (claims.iss !== o.issuer) return null;
  if (!(aud === o.domain || (Array.isArray(aud) && aud.includes(o.domain)))) return null;
  if (typeof claims.exp !== "number" || claims.exp <= now) return null;
  const fid = typeof claims.sub === "number" ? claims.sub : Number(claims.sub);
  return Number.isSafeInteger(fid) && fid > 0 ? fid : null;
}

/** `Authorization: Bearer <jwt>` to the token, or null. */
export function bearer(h: string | string[] | undefined): string | null {
  const v = Array.isArray(h) ? h[0] : h;
  const m = /^Bearer ([A-Za-z0-9_.-]{20,4096})$/.exec(v ?? "");
  return m ? m[1]! : null;
}
