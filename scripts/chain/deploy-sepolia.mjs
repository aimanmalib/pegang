// Deploys the Base Sepolia (testnet) mirror contracts (ADR 0029, 0030, 0035): PegangAgentMirror, PegangPassMirror,
// setAttester, then listMany in batches of MAX_LIST_BATCH. forge script cannot append calldata, so this script sends each
// transaction itself with the ERC-8021 builder-code suffix (KP10) on the calldata, including both contract creations.
// No pass, notice or receipt is created here. Every transaction is project setup and is never counted as usage.
//
// Usage: node scripts/chain/deploy-sepolia.mjs [--dry-run]
// Env: PEGANG_KEY_FILE (default ~/.config/pegang/keys/sepolia-deployer). The key is read from the file and never printed.
// Progress is kept in state/sepolia-deploy.json (ignored by git) so a rerun resumes instead of deploying twice.
// Input: config/sepolia.json (chainId, rpc, explorer, site, baseURI). Output: the same file with the deployment fields added,
// and evidence/sepolia-deploy.json.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient, createWalletClient, http, encodeDeployData, encodeFunctionData, encodeAbiParameters,
  concat, toHex, getAddress,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { baseSepolia } from 'viem/chains';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

/** ERC-8021 schema 0 suffix: codes joined by ",", one length byte, schema id 0x00, then the 16-byte marker. */
export function builderSuffix(codes) {
  const body = new TextEncoder().encode(codes.join(','));
  if (body.length > 255) throw new Error('builder codes too long');
  return concat([toHex(body), toHex(body.length, { size: 1 }), '0x00', '0x80218021802180218021802180218021']);
}

/** True when `data` ends with `suffix` (both hex). */
export function endsWithSuffix(data, suffix) {
  return data.toLowerCase().endsWith(suffix.slice(2).toLowerCase());
}

/** Splits tokens and symbols into batches of at most `size`, keeping order. */
export function batches(tokens, symbols, size) {
  if (tokens.length !== symbols.length) throw new Error('tokens/symbols length mismatch');
  if (!(size > 0)) throw new Error('batch size must be positive');
  const out = [];
  for (let i = 0; i < tokens.length; i += size) out.push({ tokens: tokens.slice(i, i + size), symbols: symbols.slice(i, i + size) });
  return out;
}

/** Monitored tokens from the API answer, unique by address, sorted by symbol. */
export function tokenList(apiTokens) {
  const seen = new Map();
  for (const t of apiTokens) {
    const a = getAddress(t.address);
    if (!seen.has(a)) seen.set(a, t.symbol);
  }
  const rows = [...seen.entries()].sort((x, y) => (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0));
  return { tokens: rows.map((r) => r[0]), symbols: rows.map((r) => r[1]) };
}

/** config/sepolia.json from the deployment record; project wallets cover both networks and are listed as internal. */
export function sepoliaConfig(input, rec, plan) {
  return {
    ...input,
    agent: rec.agent,
    pass: rec.pass,
    deployBlock: rec.deployBlock,
    attester: plan.attester,
    deployer: plan.deployer,
    baseURI: plan.baseURI,
    listed: plan.tokens.length,
    noticesOnchainFromId: plan.noticesOnchainFromId,
    builderSuffix: plan.suffix,
    projectWallets: plan.projectWallets,
  };
}

function artifact(file, name) {
  const a = JSON.parse(readFileSync(join(ROOT, 'contracts', 'out', file, `${name}.json`), 'utf8'));
  return { abi: a.abi, bytecode: a.bytecode.object };
}

async function fetchJson(url) {
  const r = await fetch(url, { headers: { accept: 'application/json', 'x-pegang-measure': '1' } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

async function main() {
  const dry = process.argv.includes('--dry-run');
  const net = readJson('config/sepolia.json');
  const keyDir = join(homedir(), '.config', 'pegang', 'keys');
  const addr = (n) => getAddress(readFileSync(join(keyDir, `${n}.address`), 'utf8').trim());
  const site = net.site;
  const plan = {
    chainId: net.chainId,
    rpc: net.rpc,
    explorer: net.explorer,
    site,
    deployer: addr('sepolia-deployer'),
    attester: addr('sepolia-attester'),
    baseURI: net.baseURI,
    suffix: builderSuffix([readJson('config/mainnet.json').builderCode.code]),
    projectWallets: [
      ['deployer', 8453, addr('deployer')], ['attester', 8453, addr('attester')],
      ['deployer', 84532, addr('sepolia-deployer')], ['attester', 84532, addr('sepolia-attester')],
      ['faucet-1', 11155111, addr('sepolia-titisan-1')], ['faucet-2', 11155111, addr('sepolia-titisan-2')],
    ].map(([role, chainId, address]) => ({ role, chainId, address })),
  };
  Object.assign(plan, tokenList(await fetchJson(`${site}/v1/tokens`)));
  const notices = await fetchJson(`${site}/v1/stats`);
  plan.noticesOnchainFromId = Number(notices.notices) + 1;

  const statePath = join(ROOT, 'state', 'sepolia-deploy.json');
  const rec = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : { txs: [] };
  for (const k of ['agent', 'pass']) if (rec[k]) rec[k] = getAddress(rec[k]);
  const save = () => { mkdirSync(dirname(statePath), { recursive: true }); writeFileSync(statePath, JSON.stringify(rec, null, 2) + '\n'); };

  const keyFile = process.env.PEGANG_KEY_FILE ?? join(keyDir, 'sepolia-deployer');
  const account = privateKeyToAccount(readFileSync(keyFile, 'utf8').trim());
  if (account.address !== plan.deployer) throw new Error('key file does not match sepolia-deployer.address');
  const transport = http(plan.rpc, { retryCount: 2 });
  const pub = createPublicClient({ chain: baseSepolia, transport });
  const wallet = createWalletClient({ account, chain: baseSepolia, transport });
  if ((await pub.getChainId()) !== plan.chainId) throw new Error('RPC is not Base Sepolia');

  const agentArt = artifact('PegangAgent.sol', 'PegangAgentMirror');
  const passArt = artifact('PegangPass.sol', 'PegangPassMirror');
  const send = async (step, to, data) => {
    const full = concat([data, plan.suffix]);
    if (dry) { console.log(`dry-run ${step}: ${(full.length - 2) / 2} bytes`); return { contractAddress: null, blockNumber: 0n }; }
    const hash = await wallet.sendTransaction({ to, data: full });
    const r = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== 'success') throw new Error(`${step} reverted: ${hash}`);
    const tx = await pub.getTransaction({ hash });
    if (!endsWithSuffix(tx.input, plan.suffix)) throw new Error(`${step}: suffix missing from calldata`);
    rec.txs.push({ step, hash, block: Number(r.blockNumber), gasUsed: Number(r.gasUsed), suffix: true });
    save();
    console.log(`${step}: ${hash} block ${r.blockNumber}`);
    return r;
  };

  if (!rec.agent) {
    const r = await send('deploy PegangAgentMirror', undefined, encodeDeployData({ ...agentArt, args: [plan.deployer] }));
    if (dry) return;
    rec.agent = getAddress(r.contractAddress); rec.deployBlock = Number(r.blockNumber); save();
  }
  if (!rec.pass) {
    const r = await send('deploy PegangPassMirror', undefined, encodeDeployData({ ...passArt, args: [rec.agent, plan.deployer, plan.baseURI] }));
    rec.pass = getAddress(r.contractAddress); save();
  }
  const read = (functionName, args = []) => pub.readContract({ address: rec.agent, abi: agentArt.abi, functionName, args });
  if (getAddress(await read('attester')) !== plan.attester) {
    await send('setAttester', rec.agent, encodeFunctionData({ abi: agentArt.abi, functionName: 'setAttester', args: [plan.attester] }));
  }
  const size = Number(await read('MAX_LIST_BATCH'));
  const listedAll = () => pub.multicall({
    allowFailure: false, batchSize: 4096,
    contracts: plan.tokens.map((t) => ({ address: rec.agent, abi: agentArt.abi, functionName: 'listed', args: [t] })),
  });
  const listed = await listedAll();
  const todo = { tokens: plan.tokens.filter((_, i) => !listed[i]), symbols: plan.symbols.filter((_, i) => !listed[i]) };
  for (const [i, b] of batches(todo.tokens, todo.symbols, size).entries()) {
    await send(`listMany ${i + 1}`, rec.agent, encodeFunctionData({ abi: agentArt.abi, functionName: 'listMany', args: [b.tokens, b.symbols] }));
  }
  const after = await listedAll();
  if (after.some((x) => !x)) throw new Error('some tokens are not listed');

  writeFileSync(join(ROOT, 'config', 'sepolia.json'), JSON.stringify(sepoliaConfig(net, rec, plan), null, 2) + '\n');
  const passArgs = encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'string' }], [rec.agent, plan.deployer, plan.baseURI]);
  const agentArgs = encodeAbiParameters([{ type: 'address' }], [plan.deployer]);
  writeFileSync(join(ROOT, 'evidence', 'sepolia-deploy.json'), JSON.stringify({
    chainId: plan.chainId, agent: rec.agent, pass: rec.pass, deployBlock: rec.deployBlock,
    constructorArgs: { agent: agentArgs, pass: passArgs }, listed: plan.tokens.length,
    tokensFrom: `${site}/v1/tokens`, txs: rec.txs,
  }, null, 2) + '\n');
  console.log(`agent ${rec.agent} pass ${rec.pass} listed ${plan.tokens.length}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
}
