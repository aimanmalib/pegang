// /inbox (PRD 4.6.3, 4.8): sign in with a wallet signature (EIP-4361 text written by the server, no gas), read personal
// briefings, notification settings and "delete my data". Lazy-loaded with the wallet libraries, like /pass.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Config, Connector } from "@wagmi/core";
import type { Hex } from "viem";
import { useApi } from "../api";
import { Status } from "../components/Shell";
import { fill, LOCALE, messages, type Lang } from "../i18n";
import { Link } from "../router";
import { useUi } from "../ui";
import { connectWith, rejected, signText, walletConfig, watchWallet, type PassConfig, type WalletState } from "../pass/wallet";
import "../styles/pass.css";
import "../styles/inbox.css";

interface Briefing {
  notice: number;
  kind: 2 | 3 | 4 | 5;
  symbol: string;
  block: string | null;
  timestamp: number;
  tokens: string;
  unitsBefore: string | null;
  unitsAfter: string | null;
  before: string | null;
  after: string | null;
  effectiveAt: string | null;
}
interface Prefs {
  lang: Lang;
  kinds: number[];
}
interface InboxData {
  address: string;
  pass: boolean;
  briefings: Briefing[];
  prefs: Prefs;
  kinds: number[];
  lookbackDays: number;
}
type Problem = "rejected" | "failed" | "limited" | null;

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const send = (method: string, url: string, body?: unknown) =>
  fetch(url, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? null : JSON.stringify(body) });

export default function Inbox() {
  const { t, meta } = useUi();
  const load = useApi<PassConfig | { live: false }>("/api/pass/config");
  const [address, setAddress] = useState<string | null | undefined>(undefined);
  const on = meta?.inbox === true;
  // The session route exists only when flags.inbox is on; never call it before /api/meta says so (no 404 in the console).
  const refresh = useCallback(() => {
    if (!on) return;
    fetch("/api/session")
      .then((r) => (r.ok ? (r.json() as Promise<{ address: string | null }>) : { address: null }))
      .then((j) => setAddress(j.address))
      .catch(() => setAddress(null));
  }, [on]);
  useEffect(refresh, [refresh]);

  const head = (
    <>
      <h1>{t.inbox.title}</h1>
      <p className="lead">{t.inbox.lead}</p>
    </>
  );
  if (meta && !meta.inbox) return <>{head}<p className="status">{t.inbox.off}</p></>;
  if (load.state !== "ok" || address === undefined) return <>{head}<Status text={load.state === "error" ? t.meta.error : t.meta.loading} /></>;
  const c = load.data;
  if (!c.live) return <>{head}<p className="status">{t.inbox.off}</p></>;
  return (
    <>
      {head}
      {address ? <Box key={address} onOut={refresh} /> : <SignIn c={c} onIn={refresh} />}
    </>
  );
}

function SignIn({ c, onIn }: { c: PassConfig; onIn: () => void }) {
  const { t } = useUi();
  const config = useMemo<Config>(() => walletConfig(c, t.app.name), [c, t.app.name]);
  const [w, setW] = useState<WalletState>({ address: null, chainId: null });
  const [connectors, setConnectors] = useState<readonly Connector[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);
  useEffect(() => watchWallet(config, setW, setConnectors), [config]);

  const signIn = async (account: Hex) => {
    setBusy(true);
    setProblem(null);
    try {
      const n = await send("POST", "/api/session/nonce", { address: account });
      if (n.status === 429) throw new Error("limited");
      if (!n.ok) throw new Error("failed");
      const { message } = (await n.json()) as { message: string };
      const signature = await signText(config, account, message);
      const r = await send("POST", "/api/session", { message, signature });
      if (!r.ok) throw new Error("failed");
      onIn();
    } catch (e) {
      setProblem(rejected(e) ? "rejected" : e instanceof Error && e.message === "limited" ? "limited" : "failed");
      setBusy(false);
    }
  };

  if (!w.address) {
    const list = [...connectors.filter((x) => x.id !== "coinbaseWalletSDK"), ...connectors.filter((x) => x.id === "coinbaseWalletSDK")];
    return (
      <section className="pass-step" aria-labelledby="inbox-connect">
        <h2 id="inbox-connect">{t.inbox.connect}</h2>
        {list.length ? null : <p className="muted">{t.pass.noWallet}</p>}
        <div className="wallet-list">
          {list.map((x) => (
            <button key={x.uid} type="button" className="btn-wallet" onClick={() => void connectWith(config, x, c.chainId).catch(() => undefined)}>
              {x.id === "coinbaseWalletSDK" ? t.pass.coinbase : x.name}
            </button>
          ))}
        </div>
      </section>
    );
  }
  return (
    <section className="pass-step" aria-labelledby="inbox-sign">
      <h2 id="inbox-sign" className="mono">{fill(t.pass.connected, { address: short(w.address) })}</h2>
      <button type="button" className="btn-main" disabled={busy} onClick={() => void signIn(w.address as Hex)}>
        {busy ? t.inbox.signing : t.inbox.signIn}
      </button>
      {problem ? <p className="status warn" role="alert">{t.inbox[problem]}</p> : null}
    </section>
  );
}

function Box({ onOut }: { onOut: () => void }) {
  const { t, lang } = useUi();
  const [version, setVersion] = useState(0);
  const load = useApi<InboxData>(`/api/inbox?v=${version}`);
  // A refresh after saving settings keeps the last answer on screen, so the form (and its "saved" note) stays mounted.
  const [last, setLast] = useState<InboxData | null>(null);
  useEffect(() => {
    if (load.state === "ok") setLast(load.data);
  }, [load]);
  const out = async () => {
    await send("DELETE", "/api/session").catch(() => undefined);
    onOut();
  };
  if (load.state === "error") return load.status === 401 ? <Status text={t.inbox.failed} /> : <Status text={t.inbox.unavailable} />;
  const d = load.state === "ok" ? load.data : last;
  if (!d) return <Status text={t.meta.loading} />;
  const fmtDate = (s: string | number) => new Date(Number(s) * 1000).toLocaleString(LOCALE[lang], { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
  // Briefings read in the language chosen in the settings; the page around them follows the site language.
  const bt = messages(d.prefs.lang).inbox;
  const text = (b: Briefing) =>
    fill(bt[`b${b.kind}`], {
      symbol: b.symbol,
      block: b.block ? Number(b.block).toLocaleString(LOCALE[lang]) : "",
      tokens: b.tokens,
      before: b.kind === 5 ? b.before || bt.none : (b.unitsBefore ?? ""),
      after: b.kind === 5 ? b.after || bt.none : (b.unitsAfter ?? ""),
      date: b.effectiveAt ? fmtDate(b.effectiveAt) : "",
    });
  return (
    <>
      <p className="pass-who">
        <span className="mono">{fill(t.inbox.signedInAs, { address: short(d.address) })}</span>
        <button type="button" className="btn-quiet" onClick={() => void out()}>
          {t.inbox.signOut}
        </button>
      </p>
      <section className="inbox-list" aria-labelledby="inbox-briefings">
        <h2 id="inbox-briefings">{t.inbox.briefings}</h2>
        {!d.pass ? (
          <p className="status">
            {t.inbox.noPass} <Link to="/pass">{t.inbox.getPass}</Link>
          </p>
        ) : d.briefings.length === 0 ? (
          <p className="status">{fill(t.inbox.empty, { days: d.lookbackDays })}</p>
        ) : (
          <ol className="briefings">
            {d.briefings.map((b) => (
              <li key={b.notice} className="briefing" data-testid="briefing">
                <p lang={d.prefs.lang}>{text(b)}</p>
                <p className="muted mono">
                  {fmtDate(b.timestamp)} · <Link to={`/n/${b.notice}`}>{fill(t.inbox.openNotice, { id: b.notice })}</Link>
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
      <Settings d={d} onSaved={() => setVersion((v) => v + 1)} />
      <Forget onDone={onOut} />
    </>
  );
}

function Settings({ d, onSaved }: { d: InboxData; onSaved: () => void }) {
  const { t } = useUi();
  const [prefs, setPrefs] = useState<Prefs>(d.prefs);
  const [state, setState] = useState<"idle" | "busy" | "saved" | "failed">("idle");
  const toggle = (k: number) => setPrefs((p) => ({ ...p, kinds: p.kinds.includes(k) ? p.kinds.filter((x) => x !== k) : [...p.kinds, k] }));
  const save = async () => {
    setState("busy");
    const r = await send("PUT", "/api/inbox/prefs", prefs).catch(() => null);
    setState(r?.ok ? "saved" : "failed");
    if (r?.ok) onSaved();
  };
  return (
    <section className="pass-step inbox-settings" aria-labelledby="inbox-settings">
      <h2 id="inbox-settings">{t.inbox.settings}</h2>
      <fieldset className="token-pick" disabled={state === "busy"}>
        <legend>{t.inbox.language}</legend>
        {(["en", "ms"] as const).map((l) => (
          <label key={l} className="pick">
            <input type="radio" name="inbox-lang" checked={prefs.lang === l} onChange={() => setPrefs((p) => ({ ...p, lang: l }))} />
            <span className="box round" aria-hidden="true" />
            <span>{messages(l).nav.languageName}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="token-pick" disabled={state === "busy"}>
        <legend>{t.inbox.kinds}</legend>
        {d.kinds.map((k) => (
          <label key={k} className="pick">
            <input type="checkbox" checked={prefs.kinds.includes(k)} onChange={() => toggle(k)} />
            <span className="box" aria-hidden="true" />
            <span>{t.inbox[`k${k}` as "k2"]}</span>
          </label>
        ))}
      </fieldset>
      <button type="button" className="btn-main" disabled={state === "busy"} onClick={() => void save()}>
        {t.inbox.save}
      </button>
      {state === "saved" ? <p className="status" role="status">{t.inbox.saved}</p> : state === "failed" ? <p className="status warn" role="alert">{t.inbox.unavailable}</p> : null}
    </section>
  );
}

function Forget({ onDone }: { onDone: () => void }) {
  const { t } = useUi();
  const [ask, setAsk] = useState(false);
  const [failed, setFailed] = useState(false);
  const forget = async () => {
    const r = await send("DELETE", "/api/inbox").catch(() => null);
    if (!r?.ok) return setFailed(true);
    onDone();
  };
  return (
    <section className="pass-step inbox-forget" aria-labelledby="inbox-forget">
      <h2 id="inbox-forget">{t.inbox.deleteTitle}</h2>
      <p>{t.inbox.deleteText}</p>
      {ask ? (
        <div className="wallet-list">
          <button type="button" className="btn-main btn-danger" onClick={() => void forget()}>
            {t.inbox.deleteConfirm}
          </button>
          <button type="button" className="btn-quiet" onClick={() => setAsk(false)}>
            {t.inbox.cancel}
          </button>
        </div>
      ) : (
        <button type="button" className="btn-quiet" onClick={() => setAsk(true)}>
          {t.inbox.delete}
        </button>
      )}
      {failed ? <p className="status warn" role="alert">{t.inbox.unavailable}</p> : null}
    </section>
  );
}
