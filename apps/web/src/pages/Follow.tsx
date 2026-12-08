// Follow a token's notices on Base Sepolia (testnet) from /t/<symbol> (SP4a, KP24): any wallet, no balance, no fee.
// Lazy-loaded only while meta.relay is on, so the wallet libraries never reach the read-only page otherwise.
import { useEffect, useMemo, useState } from "react";
import type { Config, Connector } from "@wagmi/core";
import type { Hex } from "viem";
import { useApi } from "../api";
import { WalletButtons } from "../components/WalletButtons";
import { fill } from "../i18n";
import { useUi } from "../ui";
import { rejected, walletConfig, watchWallet, type WalletState } from "../pass/wallet";
import { relayPost, relayProblem, signInWith, type RelayConfig } from "../pass/session";
import { useRelaySession } from "./PassSepolia";
import "../styles/pass.css";

type Problem = "failed" | "limited" | "noBalance" | "projectWallet";

export default function Follow({ token, symbol }: { token: Hex; symbol: string }) {
  const { t } = useUi();
  const load = useApi<RelayConfig>("/api/pass/sepolia/config");
  return (
    <section className="pass-step follow" aria-labelledby="follow-title">
      <h2 id="follow-title">{t.relay.follow}</h2>
      <p>{fill(t.relay.followLead, { symbol })}</p>
      {load.state === "ok" ? <Body c={load.data} token={token} symbol={symbol} /> : null}
    </section>
  );
}

function Body({ c, token, symbol }: { c: RelayConfig; token: Hex; symbol: string }) {
  const { t } = useUi();
  const config = useMemo<Config>(() => walletConfig({ ...c, live: true }, t.app.name), [c, t.app.name]);
  const [w, setW] = useState<WalletState>({ address: null, chainId: null });
  const [connectors, setConnectors] = useState<readonly Connector[]>([]);
  const [session, refresh] = useRelaySession();
  const [busy, setBusy] = useState(false);
  const [on, setOn] = useState<boolean | null>(null);
  const [txid, setTxid] = useState<Hex | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  useEffect(() => watchWallet(config, setW, setConnectors), [config]);

  if (!w.address) {
    return (
      <>
        <p className="muted">{t.relay.followSignIn}</p>
        <WalletButtons config={config} connectors={connectors} chainId={null} />
      </>
    );
  }
  const signedIn = session?.toLowerCase() === w.address.toLowerCase();
  const act = async (want: boolean) => {
    setBusy(true);
    setProblem(null);
    try {
      if (!signedIn) {
        await signInWith(config, w.address as Hex);
        refresh();
      }
      const r = await relayPost("/v1/follow/sepolia", { token, on: want });
      if (r.ok) {
        setOn(want);
        setTxid(r.txid);
      } else setProblem(relayProblem(r.error));
    } catch (e) {
      setProblem(rejected(e) ? null : "failed");
    }
    setBusy(false);
  };
  return (
    <>
      {on ? <p className="status" role="status">{fill(t.relay.following, { symbol })}</p> : null}
      <button type="button" className={on ? "btn-quiet" : "btn-main"} disabled={busy} onClick={() => void act(!on)}>
        {busy ? (signedIn ? t.relay.sending : t.relay.signing) : on ? t.relay.unfollow : t.relay.follow}
      </button>
      {txid ? (
        <p className="mono hash">
          <a href={`${c.network.explorer}/tx/${txid}`} target="_blank" rel="noreferrer">
            {t.relay.viewTx}
          </a>
        </p>
      ) : null}
      {problem ? <p className="status warn" role="alert">{fill(t.relay[problem], { symbol })}</p> : null}
    </>
  );
}
