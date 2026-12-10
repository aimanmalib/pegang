// Sign-in from smart accounts (J2h, ADR 0058) on anvil: an EOA, a deployed ERC-1271 wallet and a counterfactual ERC-6492
// wallet (the shape a new Base Account signs with) all sign the server's EIP-4361 text; a wrong key, another chain's
// signature, another domain and another chain id in the message are refused. The mock wallet binds its signature to
// the chain id like Base Account does, so "signed for another chain" is a real refusal, not a parser check.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  encodeFunctionData,
  hashMessage,
  http,
  keccak256,
  parseAbi,
  serializeErc6492Signature,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount, sign } from "viem/accounts";
import { beforeAll, describe, expect, it } from "vitest";
import { openSessionDb, Sessions } from "../src/inbox/session.js";
import { chainVerifier, inboxLimits } from "../src/inbox/setup.js";

const RPC = process.env.PEGANG_ANVIL_RPC as string;
const ORIGIN = "http://127.0.0.1:4321";
const client = createPublicClient({ transport: http(RPC) });
const wallet = createWalletClient({ transport: http(RPC) });
const FACTORY_ABI = parseAbi(["function deploy(address owner, bytes32 salt) returns (address)", "function predict(address owner, bytes32 salt) view returns (address)"]);
const artifact = (name: string) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`../../../contracts/out/MockSmartWallet.sol/${name}.json`, import.meta.url)), "utf8")) as { bytecode: { object: Hex } };

const ownerKey = generatePrivateKey();
const owner = privateKeyToAccount(ownerKey);
const stranger = privateKeyToAccount(generatePrivateKey());
let chainId: number;
let factory: Hex;
let deployed: Hex;
let sessions: Sessions;

/** The owner's ECDSA signature over MockSmartWallet.replaySafeHash for `account` on `onChain`. */
const smartSig = (account: Hex, message: string, onChain: number, key: Hex = ownerKey) =>
  sign({ hash: keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }, { type: "bytes32" }], [account, BigInt(onChain), hashMessage(message)])), privateKey: key, to: "hex" });

const wrap6492 = (salt: Hex, inner: Hex) =>
  serializeErc6492Signature({ address: factory, data: encodeFunctionData({ abi: FACTORY_ABI, functionName: "deploy", args: [owner.address, salt] }), signature: inner });

const challenge = (address: Hex) => sessions.challenge(address) as string;

beforeAll(async () => {
  chainId = await client.getChainId();
  const [from] = (await wallet.request({ method: "eth_accounts" })) as Hex[];
  const hash = await wallet.deployContract({ account: from as Hex, chain: null, abi: FACTORY_ABI, bytecode: artifact("MockSmartWalletFactory").bytecode.object });
  factory = (await client.waitForTransactionReceipt({ hash })).contractAddress as Hex;
  const salt = keccak256("0x01");
  deployed = (await client.readContract({ address: factory, abi: FACTORY_ABI, functionName: "predict", args: [owner.address, salt] })) as Hex;
  await client.waitForTransactionReceipt({ hash: await wallet.writeContract({ account: from as Hex, chain: null, address: factory, abi: FACTORY_ABI, functionName: "deploy", args: [owner.address, salt] }) });
  sessions = new Sessions(openSessionDb(":memory:"), { origin: ORIGIN, chainId, statement: "Sign in." }, { ...inboxLimits(), nonces_per_ip_per_minute: 100 }, chainVerifier(client));
});

describe("sign-in from EOAs and smart accounts", () => {
  it("accepts an EOA and refuses another key", async () => {
    const m = challenge(owner.address);
    expect((await sessions.signIn(m, await stranger.signMessage({ message: m }))).ok).toBe(false);
    const m2 = challenge(owner.address);
    const r = await sessions.signIn(m2, await owner.signMessage({ message: m2 }));
    expect(r).toMatchObject({ ok: true, address: owner.address.toLowerCase() });
  });

  it("accepts a deployed ERC-1271 wallet and refuses a wrong owner or another chain's signature", async () => {
    expect((await client.getCode({ address: deployed }))?.length).toBeGreaterThan(2);
    const bad = challenge(deployed);
    expect(await sessions.signIn(bad, await smartSig(deployed, bad, chainId, generatePrivateKey()))).toEqual({ ok: false, reason: "signature" });
    const other = challenge(deployed);
    expect(await sessions.signIn(other, await smartSig(deployed, other, chainId + 1))).toEqual({ ok: false, reason: "signature" });
    const m = challenge(deployed);
    expect(await sessions.signIn(m, await smartSig(deployed, m, chainId))).toMatchObject({ ok: true, address: deployed.toLowerCase() });
  });

  it("accepts an undeployed ERC-6492 wallet without deploying it, and refuses a wrong owner or another chain", async () => {
    const salt = keccak256("0x02");
    const account = (await client.readContract({ address: factory, abi: FACTORY_ABI, functionName: "predict", args: [owner.address, salt] })) as Hex;
    expect(await client.getCode({ address: account })).toBeUndefined();
    const bad = challenge(account);
    expect(await sessions.signIn(bad, wrap6492(salt, await smartSig(account, bad, chainId, generatePrivateKey())))).toEqual({ ok: false, reason: "signature" });
    const other = challenge(account);
    expect(await sessions.signIn(other, wrap6492(salt, await smartSig(account, other, 8453)))).toEqual({ ok: false, reason: "signature" });
    const m = challenge(account);
    expect(await sessions.signIn(m, wrap6492(salt, await smartSig(account, m, chainId)))).toMatchObject({ ok: true, address: account.toLowerCase() });
    expect(await client.getCode({ address: account })).toBeUndefined();
  });

  it("refuses a valid smart-account signature over a message for another domain or chain id", async () => {
    for (const [from, to, reason] of [
      ["URI: http://127.0.0.1:4321", "URI: https://evil.example", "domain"],
      [`Chain ID: ${chainId}`, "Chain ID: 1", "chain"],
    ] as const) {
      const m = challenge(deployed).replace(from, to);
      expect(await sessions.signIn(m, await smartSig(deployed, m, chainId))).toEqual({ ok: false, reason });
    }
  });
});
