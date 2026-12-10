import { describe, expect, it } from "vitest";
import { bearer, quickAuthFid } from "../../src/miniapp/quick-auth.js";
import { issuer } from "./helpers.js";

const ISS = "https://auth.farcaster.xyz";
const DOMAIN = "pegang.example";
const now = 1_800_000_000;
const good = { iss: ISS, aud: DOMAIN, sub: 1234, exp: now + 300, iat: now };

describe("Quick Auth tokens (J2m)", () => {
  const i = issuer();
  const check = (t: string, jwks = i.jwks) => quickAuthFid(t, { issuer: ISS, domain: DOMAIN, jwks, nowS: () => now });

  it("returns the fid of a token signed by the issuer for this domain", async () => {
    expect(await check(i.jwt(good))).toBe(1234);
  });

  it("refuses wrong audience, issuer, expiry, key, algorithm or signature", async () => {
    expect(await check(i.jwt({ ...good, aud: "other.example" }))).toBeNull();
    expect(await check(i.jwt({ ...good, iss: "https://evil.example" }))).toBeNull();
    expect(await check(i.jwt({ ...good, exp: now }))).toBeNull();
    expect(await check(issuer().jwt(good))).toBeNull();
    expect(await check(i.jwt(good, { alg: "none", kid: "k1" }))).toBeNull();
    const [h, , s] = i.jwt(good).split(".");
    const p = Buffer.from(JSON.stringify({ ...good, sub: 1 })).toString("base64url");
    expect(await check(`${h}.${p}.${s}`)).toBeNull();
  });

  it("throws when the JWKS cannot be read, so the route answers 503", async () => {
    await expect(check(i.jwt(good), async () => Promise.reject(new Error("down")))).rejects.toThrow("down");
  });

  it("reads only a Bearer header", () => {
    const t = i.jwt(good);
    expect(bearer(`Bearer ${t}`)).toBe(t);
    expect(bearer(`Basic ${t}`)).toBeNull();
    expect(bearer(undefined)).toBeNull();
  });
});
