// The relay (SP4a, KP22, KP23): a signed-in wallet asks, the server checks, writes the consent document, signs a grant
// with the attester key and the relayer sends it to the mirror contracts on Base Sepolia (testnet). The wallet pays no gas
// and never switches network. Project wallets are refused, so the project can never give itself a pass or a follow.
// One pass per holder: a second request only adds clubs not yet held, and nothing is sent when there is nothing new.
import { getAddress, isAddress } from "viem";
import type { Hex } from "../engine/types.js";
import type { ReceiptDomain } from "../receipt/voucher.js";
import type { MainnetReads, MirrorReads, RelayFunction, RelaySend } from "./chain.js";
import { canonical, consentHash, type GrantSigner, type Json } from "./grants.js";
import { dayCounter, type RelayGroup, type RelayKind, type RelayStore } from "./store.js";

export interface RelayLimits {
  pass: { grant_ttl_s: number; per_hari: number; per_ip_hari: number; max_tokens: number };
  follow: { grant_ttl_s: number; per_hari: number; per_ip_hari: number; per_dompet_hari: number };
  receipt: { per_hari: number; per_ip_hari: number };
}

export interface RelayDeps {
  store: RelayStore;
  mirror: MirrorReads;
  mainnet: MainnetReads & { chainId: number };
  sign: GrantSigner;
  send: RelaySend;
  domain: ReceiptDomain;
  /** Project wallets on every network (config/sepolia.json projectWallets), lower case. */
  projectWallets: Set<string>;
  limits: RelayLimits;
  nowS?: () => number;
}

/** What the wallet signed in with: the published proof of consent. */
export interface Proof {
  address: Hex;
  message: string;
  signature: Hex;
}

export type RelayResult =
  | { ok: true; status: "sent" | "existing"; txid: Hex | null; consent: string | null; passId?: string }
  | { ok: false; code: number; error: string; token?: Hex };

const fail = (code: number, error: string, token?: Hex): RelayResult => ({ ok: false, code, error, ...(token ? { token } : {}) });

export function relay(d: RelayDeps) {
  const nowS = d.nowS ?? (() => Math.floor(Date.now() / 1000));
  const perIp = { pass: dayCounter(nowS), follow: dayCounter(nowS), receipt: dayCounter(nowS) };
  const busy = new Set<string>();
  const network = { chainId: d.domain.chainId, contract: d.domain.verifyingContract.toLowerCase() };
  const iso = () => new Date(nowS() * 1000).toISOString();

  const limited = (grp: RelayGroup, ip: string, perDay: number, perIpDay: number, wallet?: { subject: Hex; max: number }) =>
    d.store.countDay(grp, nowS()) >= perDay || perIp[grp].over(ip, perIpDay) || (wallet ? d.store.countDay(grp, nowS(), wallet.subject) >= wallet.max : false);

  /** Records the intent, sends, records the txid. The grant must still be valid at send time. */
  async function run(kind: RelayKind, subject: Hex, ref: string, consent: Hex | null, ip: string, deadline: bigint | null, fn: RelayFunction, args: readonly unknown[]): Promise<Hex | null> {
    const id = d.store.intent(kind, subject, ref, consent, nowS());
    perIp[{ mint: "pass", join: "pass", follow: "follow", unfollow: "follow", collect: "receipt" }[kind] as RelayGroup].add(ip);
    if (deadline !== null && BigInt(nowS()) >= deadline) {
      d.store.failed(id);
      return null;
    }
    try {
      return await d.send(fn, args, (hash) => d.store.sent(id, hash));
    } catch {
      d.store.failed(id);
      return null;
    }
  }

  async function exclusive<T>(key: string, f: () => Promise<T>): Promise<T | RelayResult> {
    if (busy.has(key)) return fail(409, "busy");
    busy.add(key);
    try {
      return await f();
    } finally {
      busy.delete(key);
    }
  }

  async function pass(proof: Proof, rawTokens: unknown, ip: string): Promise<RelayResult> {
    const holder = proof.address.toLowerCase() as Hex;
    if (d.projectWallets.has(holder)) return fail(403, "project_wallet");
    if (!Array.isArray(rawTokens) || rawTokens.length === 0 || rawTokens.length > d.limits.pass.max_tokens) return fail(400, "invalid_tokens");
    if (!rawTokens.every((t) => typeof t === "string" && isAddress(t, { strict: false }))) return fail(400, "invalid_tokens");
    const tokens = [...new Set(rawTokens.map((t) => (t as string).toLowerCase() as Hex))];
    return (await exclusive(`p:${holder}`, async () => {
      for (const t of tokens) if (!(await d.mirror.listed(t))) return fail(400, "not_listed", t);
      const block = await d.mainnet.head();
      const balances: Record<string, string> = {};
      for (const t of tokens) {
        const b = await d.mainnet.balanceOf(holder, t, block);
        if (b === 0n) return fail(403, "no_balance", t);
        balances[t] = b.toString();
      }
      const id = await d.mirror.passOf(holder);
      const held = id === 0n ? [] : await d.mirror.clubsOf(holder);
      const fresh = tokens.filter((t) => !held.includes(t));
      if (id !== 0n && fresh.length === 0) {
        return { ok: true, status: "existing", txid: d.store.lastSent("pass", holder)?.txid as Hex | null ?? null, consent: null, passId: id.toString() } as RelayResult;
      }
      if (limited("pass", ip, d.limits.pass.per_hari, d.limits.pass.per_ip_hari)) return fail(429, "limited");
      const action = id === 0n ? "mint" : "join";
      const doc = canonical({
        kind: "pegang-pass-consent",
        version: 1,
        action,
        holder,
        tokens: fresh,
        network,
        mainnet: { chainId: d.mainnet.chainId, block: block.toString(), balances: Object.fromEntries(fresh.map((t) => [t, balances[t] as string])) },
        siwe: { message: proof.message, signature: proof.signature },
        recordedAt: iso(),
      } as Json);
      const hash = consentHash(doc);
      d.store.saveConsent(hash, "pass", holder, null, doc, nowS());
      const deadline = BigInt(nowS() + d.limits.pass.grant_ttl_s);
      const grant = { holder: getAddress(holder), tokens: fresh.map((t) => getAddress(t)), mainnetBlock: block, consentHash: hash, deadline };
      const sig = await d.sign.pass(d.domain, grant);
      const fn = action === "mint" ? "mintFor" : "joinFor";
      const txid = await run(action, holder, fresh.join(","), hash, ip, deadline, fn, [grant.holder, grant.tokens, block, hash, deadline, sig]);
      if (!txid) return fail(503, "relay_failed");
      return { ok: true, status: "sent", txid, consent: hash, passId: (await d.mirror.passOf(holder)).toString() } as RelayResult;
    })) as RelayResult;
  }

  async function follow(proof: Proof, rawToken: unknown, rawOn: unknown, ip: string): Promise<RelayResult> {
    const follower = proof.address.toLowerCase() as Hex;
    if (d.projectWallets.has(follower)) return fail(403, "project_wallet");
    if (typeof rawToken !== "string" || !isAddress(rawToken, { strict: false })) return fail(400, "invalid_token");
    if (rawOn !== undefined && typeof rawOn !== "boolean") return fail(400, "invalid_on");
    const token = rawToken.toLowerCase() as Hex;
    const on = rawOn !== false;
    return (await exclusive(`f:${follower}`, async () => {
      if (on && !(await d.mirror.listed(token))) return fail(400, "not_listed", token);
      const following = await d.mirror.isFollowing(follower, token);
      if (following === on) return { ok: true, status: "existing", txid: d.store.lastSent("follow", follower, token)?.txid as Hex | null ?? null, consent: null } as RelayResult;
      const l = d.limits.follow;
      if (limited("follow", ip, l.per_hari, l.per_ip_hari, { subject: follower, max: l.per_dompet_hari })) return fail(429, "limited");
      const doc = canonical({ kind: "pegang-follow-consent", version: 1, follower, token, on, network, siwe: { message: proof.message, signature: proof.signature }, recordedAt: iso() } as Json);
      const hash = consentHash(doc);
      d.store.saveConsent(hash, "follow", follower, token, doc, nowS());
      const deadline = BigInt(nowS() + l.grant_ttl_s);
      const grant = { follower: getAddress(follower), token: getAddress(token), on, consentHash: hash, deadline };
      const sig = await d.sign.follow(d.domain, grant);
      const txid = await run(on ? "follow" : "unfollow", follower, token, hash, ip, deadline, "followFor", [grant.follower, grant.token, on, hash, deadline, sig]);
      if (!txid) return fail(503, "relay_failed");
      return { ok: true, status: "sent", txid, consent: hash } as RelayResult;
    })) as RelayResult;
  }

  /** Records a signed receipt voucher on the mirror pass (collectFor, attester only). The voucher signature is checked on chain. */
  async function receipt(holder: Hex, v: { token: Hex; updateBlock: string; shareDeltaE18: string; deadline: string; signature: Hex }, ip: string): Promise<RelayResult> {
    const h = holder.toLowerCase() as Hex;
    if (d.projectWallets.has(h)) return fail(403, "project_wallet");
    return (await exclusive(`r:${h}`, async () => {
      if (limited("receipt", ip, d.limits.receipt.per_hari, d.limits.receipt.per_ip_hari)) return fail(429, "limited");
      const deadline = BigInt(v.deadline);
      const txid = await run("collect", h, `${v.token.toLowerCase()}:${v.updateBlock}`, null, ip, deadline, "collectFor", [
        getAddress(h), getAddress(v.token), BigInt(v.updateBlock), BigInt(v.shareDeltaE18), deadline, v.signature,
      ]);
      if (!txid) return fail(503, "relay_failed");
      return { ok: true, status: "sent", txid, consent: null } as RelayResult;
    })) as RelayResult;
  }

  return { pass, follow, receipt };
}

export type Relay = ReturnType<typeof relay>;
