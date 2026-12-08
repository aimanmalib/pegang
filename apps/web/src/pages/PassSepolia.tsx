// /pass in Base Sepolia mode (SP4a, KP22): balances are read on Base mainnet, the pass is recorded on Base Sepolia (testnet)
// by Pegang's relayer. The wallet connects on any network, signs one sign-in message and pays nothing.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Config, Connector } from "@wagmi/core";
import type { Hex } from "viem";
import { useApi } from "../api";
import { Status } from "../components/Shell";
import { WalletButtons } from "../components/WalletButtons";
import { fill } from "../i18n";
import { useUi } from "../ui";
import { TokenPick } from "../components/TokenPick";
import { disconnectWallet, rejected, walletConfig, watchWallet, type WalletState } from "../pass/wallet";
import { relayPost, relayProblem, sessionAddress, signInWith, type RelayConfig } from "../pass/session";

interface Eligible {
  block: string;
  passId: string | null;
  clubs: Hex[];
  tokens: { address: Hex; symbol: string }[];
}
type Problem = "rejected" | "failed" | "limited" | "noBalance" | "projectWallet";
type Step = { s: "idle" } | { s: "sending" } | { s: "done"; txid: Hex | null; consent: Hex | null; id: string } | { s: "error"; key: Problem; symbol?: string };

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function useRelaySession(): [string | null | undefined, () => void] {
  const [address, setAddress] = useState<string | null | undefined>(undefined);
  const refresh = useCallback(() => {
    sessionAddress().then(setAddress, () => setAddress(null));
  }, []);
  useEffect(refresh, [refresh]);
  return [address, refresh];
}

export default function PassSepolia() {
  const { t } = useUi();
  const load = useApi<RelayConfig>("/api/pass/sepolia/config");
  if (load.state !== "ok") return <Status text={load.state === "loading" ? t.meta.loading : t.meta.error} />;
  return (
    <>
      <p className="relay-net" data-testid="relay-network">{t.relay.network}</p>
      <p>{t.relay.lead}</p>
      {load.data.mintAllowed ? <Flow c={load.data} /> : <p className="status">{t.pass.blocked}</p>}
    </>
  );
}

function Flow({ c }: { c: RelayConfig }) {
  const { t } = useUi();
  const config = useMemo<Config>(() => walletConfig({ ...c, live: true }, t.app.name), [c, t.app.name]);
  const [w, setW] = useState<WalletState>({ address: null, chainId: null });
  const [connectors, setConnectors] = useState<readonly Connector[]>([]);
  const [session, refresh] = useRelaySession();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  useEffect(() => watchWallet(config, setW, setConnectors), [config]);

  if (!w.address) {
    return (
      <section className="pass-step" aria-labelledby="pass-connect">
        <h2 id="pass-connect">{t.pass.connect}</h2>
        <WalletButtons config={config} connectors={connectors} chainId={null} />
      </section>
    );
  }
  const who = (
    <p className="pass-who">
      <span className="mono">{fill(t.pass.connected, { address: short(w.address) })}</span>
      <button type="button" className="btn-quiet" onClick={() => void disconnectWallet(config)}>
        {t.pass.disconnect}
      </button>
    </p>
  );
  if (session === undefined) return <>{who}<Status text={t.meta.loading} /></>;
  if (session?.toLowerCase() !== w.address.toLowerCase()) {
    const signIn = async () => {
      setBusy(true);
      setProblem(null);
      try {
        await signInWith(config, w.address as Hex);
        refresh();
      } catch (e) {
        setProblem(rejected(e) ? "rejected" : e instanceof Error && e.message === "limited" ? "limited" : "failed");
      }
      setBusy(false);
    };
    return (
      <>
        {who}
        <section className="pass-step" aria-labelledby="relay-sign">
          <h2 id="relay-sign">{t.relay.signInTitle}</h2>
          <p>{t.relay.signInLead}</p>
          <button type="button" className="btn-main" disabled={busy} onClick={() => void signIn()}>
            {busy ? t.relay.signing : t.relay.signIn}
          </button>
          {problem ? <p className="status warn" role="alert">{problem === "rejected" ? t.pass.rejected : t.relay[problem === "limited" ? "limited" : "failed"]}</p> : null}
        </section>
      </>
    );
  }
  return (
    <>
      {who}
      <Choose key={w.address} c={c} address={w.address} />
    </>
  );
}

function Choose({ c, address }: { c: RelayConfig; address: Hex }) {
  const { t } = useUi();
  const load = useApi<Eligible>(`/api/pass/sepolia/eligible/${address.toLowerCase()}`);
  const [picked, setPicked] = useState<Set<Hex> | null>(null);
  const [step, setStep] = useState<Step>({ s: "idle" });
  if (load.state !== "ok") return <Status text={load.state === "loading" ? t.meta.loading : t.meta.error} />;
  if (step.s === "done") return <Done c={c} step={step} />;
  const held = new Set(load.data.clubs.map((x) => x.toLowerCase()));
  const tokens = load.data.tokens.filter((x) => !held.has(x.address.toLowerCase()));
  const chosen = picked ?? new Set(tokens.map((x) => x.address));
  const list = tokens.filter((x) => chosen.has(x.address)).map((x) => x.address);
  const already = load.data.passId ? <p className="status">{fill(t.relay.already, { n: load.data.passId })}</p> : null;
  if (!tokens.length) return already ?? <p className="status">{t.pass.none}</p>;

  const submit = async () => {
    setStep({ s: "sending" });
    const r = await relayPost("/v1/pass/sepolia", { tokens: list }).catch(() => ({ ok: false as const, error: "failed" }));
    if (r.ok) setStep({ s: "done", txid: r.txid, consent: r.consent, id: r.passId ?? load.data.passId ?? "" });
    else setStep({ s: "error", key: relayProblem(r.error), ...("token" in r && r.token ? { symbol: tokens.find((x) => x.address.toLowerCase() === r.token?.toLowerCase())?.symbol ?? r.token } : {}) });
  };
  const busy = step.s === "sending";
  return (
    <>
      {already}
      <section className="pass-step" aria-labelledby="pass-choose">
        <h2 id="pass-choose">{t.pass.choose}</h2>
        <p>{t.pass.chooseLead}</p>
        <TokenPick tokens={tokens} chosen={chosen} onChange={setPicked} disabled={busy} />
        <button type="button" className="btn-main" disabled={busy || !list.length} onClick={() => void submit()}>
          {load.data.passId ? t.relay.addClubs : t.pass.mint}
        </button>
        <div role="status" aria-live="polite">
          {step.s === "sending" ? <p className="status">{t.relay.sending}</p> : null}
          {step.s === "error" ? <p className="status warn">{fill(t.relay[step.key === "rejected" ? "failed" : step.key], { symbol: step.symbol ?? "" })}</p> : null}
        </div>
      </section>
    </>
  );
}

function Done({ c, step }: { c: RelayConfig; step: Extract<Step, { s: "done" }> }) {
  const { t } = useUi();
  return (
    <section className="pass-step" aria-labelledby="pass-done">
      <h2 id="pass-done">{fill(t.relay.done, { n: step.id })}</h2>
      {step.txid ? (
        <p className="mono hash">
          <a href={`${c.network.explorer}/tx/${step.txid}`} target="_blank" rel="noreferrer">
            {t.relay.viewTx}
          </a>{" "}
          {short(step.txid)}
        </p>
      ) : null}
      {step.consent ? (
        <p>
          <a href={`/api/consent/${step.consent}.json`} target="_blank" rel="noreferrer">
            {t.relay.consent}
          </a>
        </p>
      ) : null}
    </section>
  );
}
