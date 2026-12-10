// Notices inside a mini app host (J2m, ADR 0067): on /t/<symbol>, only while meta.miniappNotify is on AND the page runs inside a
// Base App / Farcaster host. The host adds Pegang and turns on notifications (sdk.actions.addMiniApp); the follow is kept
// for the fid that the host's Quick Auth token proves. Outside a host this renders nothing and nothing is sent.
import { useEffect, useState } from "react";
import { fill } from "../i18n";
import { useUi } from "../ui";
import "../styles/pass.css";

type Sdk = (typeof import("@farcaster/miniapp-sdk"))["sdk"];
type Me = { fid: number; follows: string[]; notifications: boolean };
type Problem = "notifyFailed" | "notifyDeclined";

export async function miniappCall(sdk: Sdk, method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<Response> {
  const init: RequestInit = body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  return sdk.quickAuth.fetch(path, init);
}

export default function MiniappNotices({ symbol }: { symbol: string }) {
  const { t } = useUi();
  const m = t.miniapp;
  const [sdk, setSdk] = useState<Sdk | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [forgotten, setForgotten] = useState(false);

  useEffect(() => {
    let live = true;
    void import("@farcaster/miniapp-sdk")
      .then(async ({ sdk: s }) => {
        if (!(await s.isInMiniApp())) return;
        if (live) setSdk(s);
        const r = await miniappCall(s, "GET", "/miniapp/me");
        if (live && r.ok) setMe((await r.json()) as Me);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (!sdk) return null;
  const on = me?.follows.some((s) => s.toLowerCase() === symbol.toLowerCase()) ?? false;

  const act = async (follow: boolean) => {
    setBusy(true);
    setProblem(null);
    setForgotten(false);
    try {
      if (follow) {
        const ctx = await sdk.context;
        if (!ctx.client.added || !ctx.client.notificationDetails) {
          try {
            await sdk.actions.addMiniApp();
          } catch {
            setProblem("notifyDeclined");
            return;
          }
        }
      }
      const r = await miniappCall(sdk, "POST", "/miniapp/follows", { symbol, on: follow });
      if (!r.ok) throw new Error(String(r.status));
      setMe((await r.json()) as Me);
    } catch {
      setProblem("notifyFailed");
    } finally {
      setBusy(false);
    }
  };

  const forget = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const r = await miniappCall(sdk, "DELETE", "/miniapp/me");
      if (!r.ok) throw new Error(String(r.status));
      setMe({ fid: me?.fid ?? 0, follows: [], notifications: false });
      setForgotten(true);
    } catch {
      setProblem("notifyFailed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="pass-step follow miniapp-notify" aria-labelledby="miniapp-notify-title">
      <h2 id="miniapp-notify-title">{m.notifyHeading}</h2>
      <p>{fill(on ? m.notifyActive : m.notifyLead, { symbol })}</p>
      <div className="miniapp-notify-actions">
        <button type="button" className={on ? "btn-quiet" : "btn-main"} disabled={busy} onClick={() => void act(!on)}>
          {fill(on ? m.notifyStop : m.notifyStart, { symbol })}
        </button>
        {me && (me.follows.length > 0 || me.notifications) ? (
          <button type="button" className="btn-quiet" disabled={busy} onClick={() => void forget()}>
            {m.notifyForget}
          </button>
        ) : null}
      </div>
      {forgotten ? <p className="status" role="status">{m.notifyForgotten}</p> : null}
      {problem ? <p className="status warn" role="alert">{m[problem]}</p> : null}
    </section>
  );
}
