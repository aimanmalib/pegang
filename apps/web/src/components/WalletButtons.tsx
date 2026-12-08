// Browser wallets found through EIP-6963 first, then Coinbase Wallet; one button each. Shared by sign-in and receipts.
import type { Config, Connector } from "@wagmi/core";
import { useUi } from "../ui";
import { connectWith } from "../pass/wallet";

/** `chainId` null connects on whatever network the wallet is on (the relay pages only sign a message). */
export function WalletButtons({ config, connectors, chainId }: { config: Config; connectors: readonly Connector[]; chainId: number | null }) {
  const { t } = useUi();
  const list = [...connectors.filter((x) => x.id !== "coinbaseWalletSDK"), ...connectors.filter((x) => x.id === "coinbaseWalletSDK")];
  return (
    <>
      {list.length ? null : <p className="muted">{t.pass.noWallet}</p>}
      <div className="wallet-list">
        {list.map((x) => (
          <button key={x.uid} type="button" className="btn-wallet" onClick={() => void connectWith(config, x, chainId).catch(() => undefined)}>
            {x.id === "coinbaseWalletSDK" ? t.pass.coinbase : x.name}
          </button>
        ))}
      </div>
    </>
  );
}
