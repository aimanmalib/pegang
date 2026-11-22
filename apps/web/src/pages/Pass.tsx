// /pass (PRD 4.8): connect a wallet, pick held tokens, see the fee estimate, mint the Holder Pass, then the card and share.
// Lazy-loaded so the wallet libraries never reach the read-only pages.
import { useEffect, useMemo, useState } from "react";
import type { Config, Connector } from "@wagmi/core";
import type { Hex } from "viem";
import { useApi } from "../api";
import { Status } from "../components/Shell";
import { fill } from "../i18n";
import { Link } from "../router";
import { useUi } from "../ui";
import { connectWith, disconnectWallet, estimateMintFee, mintPass, rejected, switchTo, walletConfig, watchWallet, type PassConfig, type WalletState } from "../pass/wallet";
import { ShareCard } from "./PassPublic";
import "../styles/pass.css";

interface Eligible {
  block: string;
  passId: string | null;
  tokens: { address: Hex; symbol: string }[];
}
type Step = { s: "idle" } | { s: "signing" } | { s: "confirming"; hash: Hex } | { s: "done"; hash: Hex; id: string | null; symbol: string | null } | { s: "error"; key: "rejected" | "failed" };

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export default function Pass() {
  const { t, lang, meta } = useUi();
  const load = useApi<PassConfig | { live: false }>("/api/pass/config");
  if (load.state !== "ok") return <Status text={load.state === "loading" ? t.meta.loading : t.meta.error} />;
  const c = load.data;
  return (
    <>
      <h1>{t.pass.title}</h1>
      <p className="lead">{t.pass.lead}</p>
      {!c.live ? (
        <>
          <p className="status">{t.pass.notLive}</p>
          <figure className="share-card">
            <img src={`/card/preview.png?lang=${lang}`} width={1200} height={675} alt={t.pass.previewAlt} />
            <figcaption className="muted">{t.pass.previewNote}</figcaption>
          </figure>
        </>
      ) : !c.mintAllowed ? <p className="status">{meta?.mintNotice ? t.pass.blocked : t.pass.notLive}</p> : <Flow c={c} />}
    </>
  );
}

function Flow({ c }: { c: PassConfig }) {
  const { t } = useUi();
  const config = useMemo<Config>(() => walletConfig(c, t.app.name), [c, t.app.name]);
  const [w, setW] = useState<WalletState>({ address: null, chainId: null });
  const [connectors, setConnectors] = useState<readonly Connector[]>([]);
  useEffect(() => watchWallet(config, setW, setConnectors), [config]);

  if (!w.address) {
    const injected = connectors.filter((x) => x.id !== "coinbaseWalletSDK");
    const cb = connectors.find((x) => x.id === "coinbaseWalletSDK");
    return (
      <section className="pass-step" aria-labelledby="pass-connect">
        <h2 id="pass-connect">{t.pass.connect}</h2>
        {injected.length ? <p>{t.pass.wallets}</p> : <p className="muted">{t.pass.noWallet}</p>}
        <div className="wallet-list">
          {[...injected, ...(cb ? [cb] : [])].map((x) => (
            <button key={x.uid} type="button" className="btn-wallet" onClick={() => void connectWith(config, x, c.chainId).catch(() => undefined)}>
              {x.id === "coinbaseWalletSDK" ? t.pass.coinbase : x.name}
            </button>
          ))}
        </div>
      </section>
    );
  }
  return (
    <>
      <p className="pass-who">
        <span className="mono">{fill(t.pass.connected, { address: short(w.address) })}</span>
        <button type="button" className="btn-quiet" onClick={() => void disconnectWallet(config)}>
          {t.pass.disconnect}
        </button>
      </p>
      {w.chainId !== c.chainId ? (
        <section className="pass-step">
          <p className="status warn">{t.pass.wrongChain}</p>
          <button type="button" className="btn-main" onClick={() => void switchTo(config, c.chainId).catch(() => undefined)}>
            {t.pass.switchChain}
          </button>
        </section>
      ) : (
        <Choose key={w.address} c={c} config={config} address={w.address} />
      )}
    </>
  );
}

function Choose({ c, config, address }: { c: PassConfig; config: Config; address: Hex }) {
  const { t } = useUi();
  const load = useApi<Eligible>(`/api/pass/eligible/${address}`);
  const [picked, setPicked] = useState<Set<Hex> | null>(null);
  const [fee, setFee] = useState<string | null | "none">(null);
  const [step, setStep] = useState<Step>({ s: "idle" });
  const tokens = load.state === "ok" ? load.data.tokens : [];
  const chosen = picked ?? new Set(tokens.map((x) => x.address));
  const list = tokens.filter((x) => chosen.has(x.address)).map((x) => x.address);
  const key = list.join(",");

  useEffect(() => {
    if (!list.length || step.s !== "idle") return;
    let live = true;
    setFee(null);
    estimateMintFee(config, c, address, list)
      .then((f) => live && setFee(f))
      .catch(() => live && setFee("none"));
    return () => {
      live = false;
    };
  }, [key, config, c, address, step.s]);

  if (load.state !== "ok") return <Status text={load.state === "loading" ? t.meta.loading : t.meta.error} />;
  if (step.s === "done") return <Done address={address} id={step.id} hash={step.hash} symbol={step.symbol} />;
  if (load.data.passId)
    return (
      <p className="status">
        {fill(t.pass.already, { n: load.data.passId })} <Link to={`/p/${address.toLowerCase()}`}>{t.pass.viewPass}</Link>
      </p>
    );
  if (!tokens.length) return <p className="status">{t.pass.none}</p>;

  const toggle = (a: Hex) => {
    const next = new Set(chosen);
    if (next.has(a)) next.delete(a);
    else next.add(a);
    setPicked(next);
  };
  const mint = async () => {
    setStep({ s: "signing" });
    try {
      const r = await mintPass(config, c, address, list, (hash) => setStep({ s: "confirming", hash }));
      setStep({ s: "done", ...r, symbol: tokens.find((x) => x.address === list[0])?.symbol ?? null });
    } catch (e) {
      setStep({ s: "error", key: rejected(e) ? "rejected" : "failed" });
    }
  };
  const busy = step.s === "signing" || step.s === "confirming";
  return (
    <section className="pass-step" aria-labelledby="pass-choose">
      <h2 id="pass-choose">{t.pass.choose}</h2>
      <p>{t.pass.chooseLead}</p>
      <fieldset className="token-pick" disabled={busy}>
        <legend className="sr-only">{t.pass.choose}</legend>
        {tokens.map((x) => (
          <label key={x.address} className="pick">
            <input type="checkbox" checked={chosen.has(x.address)} onChange={() => toggle(x.address)} />
            <span className="box" aria-hidden="true" />
            <span className="mono">{x.symbol}</span>
          </label>
        ))}
      </fieldset>
      <p className="muted">{fill(t.pass.selected, { n: list.length })}</p>
      <p className="fee" data-testid="fee">
        {fee === "none" ? t.pass.gasUnknown : fee ? fill(t.pass.gas, { fee: Number(fee).toPrecision(2) }) : t.meta.loading}
      </p>
      <button type="button" className="btn-main" disabled={busy || !list.length} onClick={() => void mint()}>
        {t.pass.mint}
      </button>
      <div role="status" aria-live="polite">
        {step.s === "idle" ? null : (
          <p className={step.s === "error" ? "status warn" : "status"}>{step.s === "signing" ? t.pass.signing : step.s === "confirming" ? t.pass.confirming : t.pass[step.key]}</p>
        )}
      </div>
    </section>
  );
}

function Done({ address, id, hash, symbol }: { address: Hex; id: string | null; hash: Hex; symbol: string | null }) {
  const { t, meta } = useUi();
  const a = address.toLowerCase();
  return (
    <section className="pass-step" aria-labelledby="pass-done">
      <h2 id="pass-done">{fill(t.pass.done, { n: id ?? "" })}</h2>
      <p className="mono hash">{fill(t.pass.tx, { hash: short(hash) })}</p>
      <ShareCard address={a} id={id ?? ""} symbol={symbol} />
      <p>
        <Link to={`/p/${a}`}>{t.pass.viewPass}</Link>
      </p>
      {meta?.receipts ? (
        <p>
          <Link to="/inbox">{t.pass.collectReceipts}</Link>
        </p>
      ) : null}
    </section>
  );
}
