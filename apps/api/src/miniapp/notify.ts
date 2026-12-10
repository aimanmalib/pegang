// Sends mini app notifications for new agent notices (J2m, ADR 0067). On each tick the API reads notices after the stored
// cursor (the first tick only records the newest id, so nothing old is sent), keeps the kinds in limits.json
// miniapp_notify.kinds, and for every fid that follows the notice's token posts to each host's notification URL:
// { notificationId, title, body, targetUrl, tokens } with at most tokens_per_request tokens. notificationId is fixed per
// notice, so a host drops a repeat. Tokens the host reports invalid are deleted; a fid past per_fid_per_day gets no more that day.
import type { NoticeRow } from "../agent/store.js";
import { noticeTitle, type NoticeText } from "../web/notices.js";
import type { MiniappStore, Target } from "./store.js";

export interface NotifyLimits {
  kinds: number[];
  per_fid_per_day: number;
  title_max: number;
  body_max: number;
  tokens_per_request: number;
  send_timeout_ms: number;
}

export interface SendResult {
  successfulTokens: string[];
  invalidTokens: string[];
  rateLimitedTokens: string[];
}

export type PostNotification = (url: string, body: Record<string, unknown>) => Promise<SendResult | null>;

export interface NotifyDeps {
  store: MiniappStore;
  /** Notices with id > since, oldest first. */
  since: (id: number, limit: number) => NoticeRow[];
  latestId: () => number | null;
  post: PostNotification;
  allowed: (url: string) => boolean;
  limits: NotifyLimits;
  text: NoticeText;
  /** Title template with {symbol} (config/i18n miniapp.notifyTitle). */
  title: string;
  publicUrl: string;
  now?: () => Date;
}

const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);

/** Host names (or parent domains) from config/miniapp.json notify.notification_hosts. */
export function hostAllowed(hosts: string[]): (url: string) => boolean {
  return (url) => {
    try {
      const u = new URL(url);
      if (u.protocol !== "https:" || u.port !== "" || u.username !== "" || u.password !== "") return false;
      const h = u.hostname.toLowerCase();
      return hosts.some((d) => h === d || h.endsWith(`.${d}`));
    } catch {
      return false;
    }
  };
}

/** POST with a timeout; a reply without the expected arrays counts as a failure (null). */
export function fetchPost(timeoutMs: number, fetchFn: typeof fetch = fetch): PostNotification {
  return async (url, body) => {
    try {
      const r = await fetchFn(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
      if (!r.ok) return null;
      const j = (await r.json()) as { result?: Partial<SendResult> };
      const res = j.result;
      if (!res || !Array.isArray(res.successfulTokens) || !Array.isArray(res.invalidTokens) || !Array.isArray(res.rateLimitedTokens)) return null;
      return { successfulTokens: res.successfulTokens, invalidTokens: res.invalidTokens, rateLimitedTokens: res.rateLimitedTokens };
    } catch {
      return null;
    }
  };
}

/** One pass over new notices; returns how many notifications hosts accepted. */
export async function notifyOnce(d: NotifyDeps): Promise<{ sent: number; notices: number }> {
  const cursor = d.store.cursor();
  if (cursor === null) {
    d.store.setCursor(d.latestId() ?? 0);
    return { sent: 0, notices: 0 };
  }
  const rows = d.since(cursor, 50);
  const kinds = new Set(d.limits.kinds);
  let sent = 0;
  for (const n of rows) {
    if (kinds.has(n.kind)) sent += await notifyNotice(d, n);
    d.store.setCursor(n.id);
  }
  return { sent, notices: rows.length };
}

async function notifyNotice(d: NotifyDeps, n: NoticeRow): Promise<number> {
  const day = (d.now?.() ?? new Date()).toISOString().slice(0, 10);
  const room = new Map<number, number>();
  const byUrl = new Map<string, Target[]>();
  for (const t of d.store.targetsFor(n.token)) {
    if (!d.allowed(t.url)) continue;
    if (!room.has(t.fid)) room.set(t.fid, d.limits.per_fid_per_day - d.store.sentToday(t.fid, day));
    if ((room.get(t.fid) ?? 0) <= 0) continue;
    byUrl.set(t.url, [...(byUrl.get(t.url) ?? []), t]);
  }
  const title = cut(d.title.replace("{symbol}", n.symbol), d.limits.title_max);
  const body = cut(noticeTitle(n, d.text), d.limits.body_max);
  const targetUrl = `${d.publicUrl}/t/${encodeURIComponent(n.symbol)}`;
  let sent = 0;
  for (const [url, targets] of byUrl) {
    for (let i = 0; i < targets.length; i += d.limits.tokens_per_request) {
      const chunk = targets.slice(i, i + d.limits.tokens_per_request);
      const r = await d.post(url, { notificationId: `pegang-notice-${n.id}`, title, body, targetUrl, tokens: chunk.map((t) => t.token) });
      if (!r) continue;
      for (const tok of r.invalidTokens) d.store.dropToken(url, tok);
      const ok = new Set(r.successfulTokens);
      for (const t of chunk) {
        if (!ok.has(t.token)) continue;
        d.store.countSent(t.fid, day);
        room.set(t.fid, (room.get(t.fid) ?? 0) - 1);
        sent++;
      }
    }
  }
  return sent;
}
