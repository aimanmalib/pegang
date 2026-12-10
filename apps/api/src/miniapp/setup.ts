// Wiring for mini app notifications (J2m, ADR 0067) from config/miniapp.json notify, limits.json miniapp_notify and
// config/i18n (miniapp.notifyTitle, notices). Used by bin/api.ts only while flags.json miniapp_notify is on.
import type { Db } from "../engine/db.js";
import { loadConfig, loadMessages } from "../config.js";
import { latestNotices, noticesSince, hasNoticeTables } from "../agent/store.js";
import type { NoticeText } from "../web/notices.js";
import type { MiniappConfig } from "../web/miniapp.js";
import { keyActiveCached, registryKeyData } from "./keys.js";
import { fetchPost, hostAllowed, notifyOnce, type NotifyLimits } from "./notify.js";
import { cachedJwks } from "./quick-auth.js";
import type { MiniappNotifyRoutes } from "./routes.js";
import { MiniappStore } from "./store.js";

export type MiniappNotifyLimits = NotifyLimits & { poll_s: number; max_follows: number; key_cache_s: number; jwks_cache_s: number; per_ip_per_minute: number; body_bytes: number };

export function miniappNotify(o: { engine: Db; store: MiniappStore; publicUrl: string; tokens: MiniappNotifyRoutes["tokens"]; log: (e: string, d: Record<string, unknown>) => void }) {
  const config = loadConfig<MiniappConfig>("miniapp");
  const n = config.notify;
  if (!n || !config.webhook_path) throw new Error("config/miniapp.json notify or webhook_path missing");
  const limits = loadConfig<{ miniapp_notify: MiniappNotifyLimits }>("limits").miniapp_notify;
  const en = loadMessages("en") as { notices: NoticeText; miniapp: { notifyTitle: string } };
  const allowed = hostAllowed(n.notification_hosts);
  const routes: Omit<MiniappNotifyRoutes, "ip"> = {
    webhookPath: config.webhook_path,
    store: o.store,
    keyActive: keyActiveCached(registryKeyData(n.key_registry.rpc, n.key_registry.address as `0x${string}`), limits.key_cache_s),
    jwks: cachedJwks(`${n.quick_auth.origin}/.well-known/jwks.json`, limits.jwks_cache_s),
    issuer: n.quick_auth.origin,
    domain: new URL(o.publicUrl).hostname,
    allowed,
    tokens: o.tokens,
    limits,
    log: o.log,
  };
  const tick = () =>
    notifyOnce({
      store: o.store,
      since: (id, l) => (hasNoticeTables(o.engine) ? noticesSince(o.engine, id, l) : []),
      latestId: () => (hasNoticeTables(o.engine) ? (latestNotices(o.engine, 1)[0]?.id ?? null) : null),
      post: fetchPost(limits.send_timeout_ms),
      allowed,
      limits,
      text: en.notices,
      title: en.miniapp.notifyTitle,
      publicUrl: o.publicUrl,
    });
  /** Starts the timer; a failed pass is logged and the next one tries again. */
  const start = () => {
    let busy = false;
    const run = async () => {
      if (busy) return;
      busy = true;
      try {
        const r = await tick();
        if (r.sent > 0) o.log("miniapp_notified", r);
      } catch (e) {
        o.log("miniapp_notify_error", { error: e instanceof Error ? e.message : String(e) });
      } finally {
        busy = false;
      }
    };
    void run();
    setInterval(() => void run(), limits.poll_s * 1000).unref();
  };
  return { routes, start };
}
