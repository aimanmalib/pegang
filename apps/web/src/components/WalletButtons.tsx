// Base Account (passkey, no extension) as the main button, then browser wallets found through EIP-6963, then Coinbase
// Wallet; one button each. Shared by sign-in, the pass flow and receipts.
import type { Config, Connector } from "@wagmi/core";
import { useUi } from "../ui";
import { COINBASE_SDK, connectWith, orderConnectors } from "../pass/wallet";

/** `chainId` null connects on the first configured chain (the relay pages only sign a message). */
export function WalletButtons({ config, connectors, chainId }: { config: Config; connectors: readonly Connector[]; chainId: number | null }) {
  const { t } = useUi();
  const { base, others } = orderConnectors(connectors);
  const go = (x: Connector) => void connectWith(config, x, chainId).catch(() => undefined);
  const injected = others.filter((x) => x.id !== COINBASE_SDK);
  return (
    <>
      {base ? (
        <div className="wallet-main">
          <button type="button" className="btn-main" data-testid="base-account" onClick={() => go(base)}>
            {t.pass.baseAccount}
          </button>
          <p className="muted wallet-hint">{t.pass.baseAccountHint}</p>
        </div>
      ) : null}
      {others.length ? (base || injected.length ? <p>{t.pass.wallets}</p> : null) : <p className="muted">{t.pass.noWallet}</p>}
      <div className="wallet-list">
        {others.map((x) => (
          <button key={x.uid} type="button" className="btn-wallet" onClick={() => go(x)}>
            {x.id === COINBASE_SDK ? t.pass.coinbase : x.name}
          </button>
        ))}
      </div>
    </>
  );
}
