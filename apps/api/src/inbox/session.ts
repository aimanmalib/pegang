// Wallet sessions (PRD 4.6.3, 4.14): sign-in with an EIP-4361 message the server writes, a single-use nonce bound to the
// site's own domain and chain, and an opaque session token in an HttpOnly cookie. Lives in its own SQLite file
// (sessions.db), apart from the engine and cache databases. Only the token's sha256 is stored.
import { createHash, randomBytes } from "node:crypto";
import Database from "better-sqlite3";
import { getAddress, isAddress } from "viem";
import { createSiweMessage, generateSiweNonce, parseSiweMessage } from "viem/siwe";
import type { Db } from "../engine/db.js";
import type { Hex } from "../engine/types.js";

export interface SessionLimits {
  nonce_ttl_s: number;
  session_days: number;
  nonces_per_ip_per_minute: number;
  max_open_nonces: number;
  cookie: string;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS nonces (nonce TEXT PRIMARY KEY, address TEXT NOT NULL, issued_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, address TEXT NOT NULL, expires_at INTEGER NOT NULL, message TEXT, signature TEXT);
CREATE TABLE IF NOT EXISTS prefs (address TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
`;

export function openSessionDb(path: string): Db {
  const db = new Database(path);
  if (path !== ":memory:") db.pragma("journal_mode = WAL");
  db.exec(SCHEMA);
  // Sessions created before the relay (SP4a) have no message/signature columns; ADD COLUMN keeps every row.
  const cols = (db.prepare("PRAGMA table_info(sessions)").all() as { name: string }[]).map((c) => c.name);
  for (const c of ["message", "signature"]) if (!cols.includes(c)) db.exec(`ALTER TABLE sessions ADD COLUMN ${c} TEXT`);
  return db;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Who the site is: its origin (scheme + host) and the chain a signature is for. */
export interface Site {
  origin: string;
  chainId: number;
  statement: string;
}

/** Signature check; production asks the chain so smart contract wallets (ERC-1271, ERC-6492) work too. */
export type VerifySignature = (address: Hex, message: string, signature: Hex) => Promise<boolean>;

export type SignInResult = { ok: true; address: Hex; token: string; expiresAt: number } | { ok: false; reason: string };

export class Sessions {
  constructor(
    private readonly db: Db,
    private readonly site: Site,
    private readonly limits: SessionLimits,
    private readonly verify: VerifySignature,
    private readonly nowS: () => number = () => Math.floor(Date.now() / 1000),
  ) {}

  private prune(now: number): void {
    this.db.prepare("DELETE FROM nonces WHERE issued_at <= ?").run(now - this.limits.nonce_ttl_s);
    this.db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
  }

  /** The exact message the wallet signs. Null when too many nonces are open (the store stays bounded). */
  challenge(address: Hex): string | null {
    const now = this.nowS();
    this.prune(now);
    const open = (this.db.prepare("SELECT COUNT(*) AS n FROM nonces").get() as { n: number }).n;
    if (open >= this.limits.max_open_nonces) return null;
    const nonce = generateSiweNonce();
    this.db.prepare("INSERT INTO nonces VALUES (?, ?, ?)").run(nonce, address.toLowerCase(), now);
    const url = new URL(this.site.origin);
    return createSiweMessage({
      domain: url.host,
      address: getAddress(address),
      statement: this.site.statement,
      uri: url.origin,
      version: "1",
      chainId: this.site.chainId,
      nonce,
      issuedAt: new Date(now * 1000),
      expirationTime: new Date((now + this.limits.nonce_ttl_s) * 1000),
    });
  }

  /** Checks domain, uri, chain, times, the nonce (consumed whatever the outcome) and the signature. */
  async signIn(message: string, signature: Hex): Promise<SignInResult> {
    const now = this.nowS();
    const m = parseSiweMessage(message);
    if (!m.address || !isAddress(m.address) || !m.nonce) return { ok: false, reason: "malformed" };
    const nonce = this.db.prepare("DELETE FROM nonces WHERE nonce = ? RETURNING address, issued_at").get(m.nonce) as
      | { address: string; issued_at: number }
      | undefined;
    if (!nonce || nonce.issued_at <= now - this.limits.nonce_ttl_s) return { ok: false, reason: "nonce" };
    if (nonce.address !== m.address.toLowerCase()) return { ok: false, reason: "nonce" };
    const url = new URL(this.site.origin);
    if (m.domain !== url.host || m.uri !== url.origin) return { ok: false, reason: "domain" };
    if (m.chainId !== this.site.chainId || m.version !== "1") return { ok: false, reason: "chain" };
    if (m.expirationTime && m.expirationTime.getTime() <= now * 1000) return { ok: false, reason: "expired" };
    if (m.notBefore && m.notBefore.getTime() > now * 1000) return { ok: false, reason: "expired" };
    if (!/^0x[0-9a-fA-F]+$/.test(signature)) return { ok: false, reason: "signature" };
    const valid = await this.verify(m.address, message, signature).catch(() => false);
    if (!valid) return { ok: false, reason: "signature" };
    const token = randomBytes(32).toString("base64url");
    const expiresAt = now + this.limits.session_days * 86_400;
    this.db
      .prepare("INSERT INTO sessions (token_hash, address, expires_at, message, signature) VALUES (?, ?, ?, ?, ?)")
      .run(sha(token), m.address.toLowerCase(), expiresAt, message, signature);
    return { ok: true, address: m.address.toLowerCase() as Hex, token, expiresAt };
  }

  /** The signed-in address for a cookie token, or null. */
  addressOf(token: string | undefined): Hex | null {
    if (!token) return null;
    const r = this.db.prepare("SELECT address FROM sessions WHERE token_hash = ? AND expires_at > ?").get(sha(token), this.nowS()) as
      | { address: string }
      | undefined;
    return r ? (r.address as Hex) : null;
  }

  /** The signed-in address with the EIP-4361 message and signature it signed in with (the consent proof the relay
   * publishes), or null. Sessions from before the relay have no proof and must sign in again. */
  proofOf(token: string | undefined): { address: Hex; message: string; signature: Hex } | null {
    if (!token) return null;
    const r = this.db
      .prepare("SELECT address, message, signature FROM sessions WHERE token_hash = ? AND expires_at > ?")
      .get(sha(token), this.nowS()) as { address: string; message: string | null; signature: string | null } | undefined;
    return r && r.message && r.signature ? { address: r.address as Hex, message: r.message, signature: r.signature as Hex } : null;
  }

  signOut(token: string | undefined): void {
    if (token) this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha(token));
  }

  prefs<T>(address: Hex): T | null {
    const r = this.db.prepare("SELECT data FROM prefs WHERE address = ?").get(address.toLowerCase()) as { data: string } | undefined;
    return r ? (JSON.parse(r.data) as T) : null;
  }

  savePrefs(address: Hex, data: unknown): void {
    this.db
      .prepare("INSERT INTO prefs VALUES (?, ?, ?) ON CONFLICT(address) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at")
      .run(address.toLowerCase(), JSON.stringify(data), this.nowS());
  }

  /** "Delete my data": settings, every session and any open nonce for the address. On-chain records are not ours to remove. */
  forget(address: Hex): void {
    const a = address.toLowerCase();
    this.db.transaction(() => {
      for (const t of ["prefs", "sessions", "nonces"]) this.db.prepare(`DELETE FROM ${t} WHERE address = ?`).run(a);
    })();
  }

  /** Rows held for an address (tests and the delete check). */
  rowsFor(address: Hex): number {
    const a = address.toLowerCase();
    return ["prefs", "sessions", "nonces"].reduce(
      (n, t) => n + (this.db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE address = ?`).get(a) as { n: number }).n,
      0,
    );
  }
}

/** One cookie value from a Cookie header. */
export function cookieValue(header: string | string[] | undefined, name: string): string | undefined {
  const raw = Array.isArray(header) ? header.join(";") : (header ?? "");
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

export function sessionCookie(name: string, value: string, maxAgeS: number, secure: boolean): string {
  return [`${name}=${value}`, "Path=/", "HttpOnly", "SameSite=Strict", `Max-Age=${maxAgeS}`, ...(secure ? ["Secure"] : [])].join("; ");
}
