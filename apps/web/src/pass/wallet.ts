// Wallet connection for the pass flow (PRD 4.8): EIP-6963 discovery of browser wallets plus the Coinbase Wallet SDK, through
// @wagmi/core, with Base Account (passkey smart account, ADR 0058) first. Every transaction carries the builder-code data suffix the API reports. Loaded only on /pass and /inbox.
import { baseAccount, coinbaseWallet } from "@wagmi/connectors";
import {
  connect,
  createConfig,
  disconnect,
  getConnection,
  getConnectors,
  getGasPrice,
  reconnect,
  signMessage,
  estimateGas,
  http,
  switchChain,
  waitForTransactionReceipt,
  watchConnection,
  watchConnectors,
  writeContract,
  type Config,
  type Connector,
} from "@wagmi/core";
import { defineChain, encodeFunctionData, formatEther, parseAbi, parseEventLogs, type Hex } from "viem";
import { base } from "viem/chains";

export interface PassConfig {
  live: true;
  chainId: number;
  agent: Hex;
  pass: Hex;
  rpc: string;
  dataSuffix: Hex;
  maxTokens: number;
  mintAllowed: boolean;
}

const ABI = parseAbi(["function mint(address[] tokens) returns (uint256)", "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)"]);

export function walletConfig(c: PassConfig, appName: string): Config {
  const chain =
    c.chainId === base.id
      ? base
      : defineChain({ id: c.chainId, name: `Chain ${c.chainId}`, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [c.rpc] } } });
  return createConfig({
    chains: [chain],
    // Telemetry off: the SDK would inject an inline analytics script (blocked by our CSP) and report visits to a third party.
    connectors: [baseAccount({ appName, preference: { telemetry: false } }), coinbaseWallet({ appName })],
    transports: { [chain.id]: http(c.rpc) },
    multiInjectedProviderDiscovery: true,
  });
}

export interface WalletState {
  address: Hex | null;
  chainId: number | null;
}

export function watchWallet(config: Config, on: (s: WalletState) => void, onConnectors: (c: readonly Connector[]) => void): () => void {
  const read = () => {
    const a = getConnection(config);
    on({ address: (a.address as Hex | undefined) ?? null, chainId: a.chainId ?? null });
  };
  read();
  onConnectors(getConnectors(config));
  void reconnect(config).catch(() => undefined);
  const stopA = watchConnection(config, { onChange: read });
  const stopC = watchConnectors(config, { onChange: (c) => onConnectors(c) });
  return () => {
    stopA();
    stopC();
  };
}

/** Connector ids drawn with their own label (the rest are EIP-6963 wallets, shown by name). */
export const BASE_ACCOUNT = "baseAccount";
export const COINBASE_SDK = "coinbaseWalletSDK";

/** Base Account first, then browser wallets found through EIP-6963, then the Coinbase Wallet SDK. */
export function orderConnectors(list: readonly Connector[]): { base: Connector | null; others: Connector[] } {
  const base = list.find((x) => x.id === BASE_ACCOUNT) ?? null;
  const rest = list.filter((x) => x.id !== BASE_ACCOUNT);
  return { base, others: [...rest.filter((x) => x.id !== COINBASE_SDK), ...rest.filter((x) => x.id === COINBASE_SDK)] };
}

export const connectWith = (config: Config, connector: Connector, chainId: number | null) => connect(config, chainId === null ? { connector } : { connector, chainId });
export const disconnectWallet = (config: Config) => disconnect(config);
export const switchTo = (config: Config, chainId: number) => switchChain(config, { chainId });

/** Fee estimate in ETH for mint(tokens) from this account, including the builder-code suffix. */
export async function estimateMintFee(config: Config, c: PassConfig, account: Hex, tokens: Hex[]): Promise<string> {
  const data = (encodeFunctionData({ abi: ABI, functionName: "mint", args: [tokens] }) + c.dataSuffix.slice(2)) as Hex;
  const [gas, price] = await Promise.all([estimateGas(config, { account, to: c.pass, data, chainId: c.chainId }), getGasPrice(config, { chainId: c.chainId })]);
  return formatEther(gas * price);
}

/** Sends mint(tokens) and waits for one confirmation. Returns the transaction hash and the new pass number. */
export async function mintPass(config: Config, c: PassConfig, account: Hex, tokens: Hex[], onSent: (hash: Hex) => void) {
  const hash = await writeContract(config, { address: c.pass, abi: ABI, functionName: "mint", args: [tokens], account, chainId: c.chainId, dataSuffix: c.dataSuffix });
  onSent(hash);
  const receipt = await waitForTransactionReceipt(config, { hash, chainId: c.chainId, confirmations: 1 });
  if (receipt.status !== "success") throw new Error("reverted");
  const minted = parseEventLogs({ abi: ABI, logs: receipt.logs, eventName: "Transfer" }).find((l) => l.address.toLowerCase() === c.pass.toLowerCase());
  return { hash, id: minted ? minted.args.tokenId.toString() : null };
}

const RECEIPT_ABI = parseAbi(["function collect(address token, uint256 updateBlock, uint256 shareDeltaE18, uint64 deadline, bytes sig)"]);

export interface ReceiptVoucher {
  token: Hex;
  updateBlock: string;
  shareDeltaE18: string;
  deadline: string;
  signature: Hex;
}

/** Sends collect(...) for one voucher from /v1/receipt and waits for one confirmation. Records a receipt; moves no value. */
export async function collectReceipt(config: Config, c: PassConfig, account: Hex, v: ReceiptVoucher, onSent: (hash: Hex) => void): Promise<Hex> {
  const args = [v.token, BigInt(v.updateBlock), BigInt(v.shareDeltaE18), BigInt(v.deadline), v.signature] as const;
  const hash = await writeContract(config, { address: c.pass, abi: RECEIPT_ABI, functionName: "collect", args, account, chainId: c.chainId, dataSuffix: c.dataSuffix });
  onSent(hash);
  const receipt = await waitForTransactionReceipt(config, { hash, chainId: c.chainId, confirmations: 1 });
  if (receipt.status !== "success") throw new Error("reverted");
  return hash;
}

/** Sign-in signature (EIP-4361 text written by the server); no transaction, no gas. */
export const signText = (config: Config, account: Hex, message: string) => signMessage(config, { account, message });

/** True when the wallet refused (EIP-1193 code 4001 or a wagmi UserRejectedRequestError). */
export function rejected(e: unknown): boolean {
  for (let x = e as { code?: number; name?: string; cause?: unknown } | undefined; x; x = x.cause as typeof x) {
    if (x.code === 4001 || x.name === "UserRejectedRequestError") return true;
  }
  return false;
}
