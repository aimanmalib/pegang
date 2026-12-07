// Dividend receipts on /inbox (PRD 4.3.2, 4.7): "Collect receipts" asks POST /v1/receipt for the vouchers of the signed-in
// wallet, then each one is recorded on chain by that wallet through PegangPass.collect. A receipt moves no value.
import { CLIENT_HEADERS } from "../api";
import { useEffect, useMemo, useState } from "react";
import type { Config, Connector } from "@wagmi/core";
import { formatUnits, type Hex } from "viem";
import { WalletButtons } from "../components/WalletButtons";
import { fill, LOCALE } from "../i18n";
import { useUi } from "../ui";
import { collectReceipt, rejected, switchTo, walletConfig, watchWallet, type PassConfig, type ReceiptVoucher, type WalletState } from "../pass/wallet";

interface Voucher extends Partial<ReceiptVoucher> {
  token: Hex;
  symbol: string;
  updateBlock: string;
  timestamp: number;
  raw: string;
  shareDeltaE18: string;
  collected: boolean;
}
type Load = { s: "idle" } | { s: "loading" } | { s: "error"; key: "receiptsFailed" | "limited" } | { s: "ok"; receipts: Voucher[] };
type Step = { s: "sending" } | { s: "confirming" } | { s: "done"; hash: Hex } | { s: "error"; key: "receiptRejected" | "receiptFailed" };

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
/** Fixed decimals for display only; the voucher keeps the exact integer. */
const fmt = (v: string, decimals: number, dp: number, locale: string) =>
  Number(formatUnits(BigInt(v), decimals)).toLocaleString(locale, { minimumFractionDigits: dp, maximumFractionDigits: dp });

export function Receipts({ c, address, fmtDate }: { c: PassConfig; address: Hex; fmtDate: (s: number) => string }) {
  const { t, lang } = useUi();
  const r = t.receipts;
  const config = useMemo<Config>(() => walletConfig(c, t.app.name), [c, t.app.name]);
  const [w, setW] = useState<WalletState>({ address: null, chainId: null });
  const [connectors, setConnectors] = useState<readonly Connector[]>([]);
  const [load, setLoad] = useState<Load>({ s: "idle" });
  const [steps, setSteps] = useState<Record<string, Step>>({});
  useEffect(() => watchWallet(config, setW, setConnectors), [config]);
  const same = w.address !== null && w.address.toLowerCase() === address.toLowerCase();

  const ask = async () => {
    setLoad({ s: "loading" });
    try {
      const res = await fetch("/v1/receipt", { method: "POST", headers: { ...CLIENT_HEADERS, "content-type": "application/json" }, body: "{}" });
      if (!res.ok) return setLoad({ s: "error", key: res.status === 429 ? "limited" : "receiptsFailed" });
      setLoad({ s: "ok", receipts: ((await res.json()) as { receipts: Voucher[] }).receipts });
    } catch {
      setLoad({ s: "error", key: "receiptsFailed" });
    }
  };

  const record = async (v: Voucher) => {
    const id = `${v.token}:${v.updateBlock}`;
    const set = (s: Step) => setSteps((x) => ({ ...x, [id]: s }));
    set({ s: "sending" });
    try {
      if (w.chainId !== c.chainId) await switchTo(config, c.chainId);
      const hash = await collectReceipt(config, c, address, v as ReceiptVoucher, () => set({ s: "confirming" }));
      set({ s: "done", hash });
    } catch (e) {
      set({ s: "error", key: rejected(e) ? "receiptRejected" : "receiptFailed" });
    }
  };

  const locale = LOCALE[lang];
  return (
    <section className="pass-step receipts" aria-labelledby="inbox-receipts">
      <h2 id="inbox-receipts">{r.title}</h2>
      <p className="muted">{r.lead}</p>
      {load.s === "ok" ? null : (
        <button type="button" className="btn-main" disabled={load.s === "loading"} onClick={() => void ask()}>
          {load.s === "loading" ? r.loading : r.collect}
        </button>
      )}
      {load.s === "error" ? <p className="status warn" role="alert">{load.key === "limited" ? t.inbox.limited : r.failed}</p> : null}
      {load.s === "ok" && load.receipts.length === 0 ? <p className="status">{r.none}</p> : null}
      {load.s === "ok" && load.receipts.length > 0 && !same ? (
        <div className="receipts-wallet">
          <p className="status">{fill(r.otherWallet, { address: short(address) })}</p>
          <WalletButtons config={config} connectors={connectors} chainId={c.chainId} />
        </div>
      ) : null}
      {load.s === "ok" && load.receipts.length > 0 ? (
        <ol className="briefings">
          {load.receipts.map((v) => {
            const step = steps[`${v.token}:${v.updateBlock}`];
            const done = v.collected || step?.s === "done";
            return (
              <li key={`${v.token}:${v.updateBlock}`} className="briefing receipt" data-testid="receipt">
                <p>
                  {fill(r.line, {
                    symbol: v.symbol,
                    block: Number(v.updateBlock).toLocaleString(locale),
                    tokens: fmt(v.raw, 8, 4, locale),
                    units: fmt(v.shareDeltaE18, 18, 6, locale),
                  })}
                </p>
                <p className="muted mono">{fmtDate(v.timestamp)}</p>
                {done ? (
                  <p className="status" role="status">
                    {step?.s === "done" ? fill(r.done, { hash: short(step.hash) }) : r.collected}
                  </p>
                ) : (
                  <button type="button" className="btn-quiet" disabled={!same || step?.s === "sending" || step?.s === "confirming"} onClick={() => void record(v)}>
                    {step?.s === "sending" ? r.sending : step?.s === "confirming" ? r.confirming : fill(r.record, { symbol: v.symbol })}
                  </button>
                )}
                {step?.s === "error" ? <p className="status warn" role="alert">{r[step.key]}</p> : null}
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}
