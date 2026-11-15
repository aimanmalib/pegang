// Read-only spike (PRD 4.2): re-verifies the chain facts Pegang relies on and records
// vectors + raw RPC answers so later engine tests can run offline.
// Usage: node scripts/spike/spike.mjs   (writes config/mainnet.json, evidence/vectors.json, evidence/fixtures/*)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  decodeAbiParameters, decodeFunctionResult, encodeFunctionData, parseAbi, parseAbiParameters, toFunctionSelector,
} from 'viem';
import { createRecorder, hex } from './rpc.mjs';
import { fetchAllTokens, fetchChains, trimToken } from './coinbase.mjs';
import { firstTrue } from './bisect.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cfgPath = join(root, 'config', 'mainnet.json');
const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
const spec = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'spec.json'), 'utf8'));

const WAD = 10n ** 18n;
const b20 = parseAbi([
  'function multiplier() view returns (uint256)',
  'function uiMultiplier() view returns (uint256)',
  'function newUIMultiplier() view returns (uint256)',
  'function effectiveAt() view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function balanceOf(address) view returns (uint256)',
  'function balanceOfUI(address) view returns (uint256)',
]);
const mc3 = parseAbi([
  'struct Call3 { address target; bool allowFailure; bytes callData; }',
  'struct Result { bool success; bytes returnData; }',
  'function aggregate3(Call3[] calls) payable returns (Result[] returnData)',
]);
const enc = (functionName, args = []) => encodeFunctionData({ abi: b20, functionName, args });
const dec = (functionName, data) => decodeFunctionResult({ abi: b20, functionName, data });

function checkSelectors() {
  const out = {};
  for (const [name, sel] of Object.entries(spec.selectors)) {
    const computed = toFunctionSelector(spec.signatures[name]);
    if (computed !== sel) throw new Error(`selector ${name}: expected ${sel}, computed ${computed}`);
    out[name] = sel;
  }
  return out;
}

async function aggregate(rpc, calls, block) {
  const data = encodeFunctionData({ abi: mc3, functionName: 'aggregate3', args: [calls] });
  const raw = await rpc.call(spec.multicall3, data, block);
  if (!raw) throw new Error('aggregate3 returned nothing');
  return decodeFunctionResult({ abi: mc3, functionName: 'aggregate3', data: raw });
}

async function multiplierAt(rpc, token, block) {
  const raw = await rpc.call(token, enc('multiplier'), hex(block));
  if (!raw) return null;
  const v = dec('multiplier', raw);
  return v === 0n ? null : v;
}

async function findHolder(logsRpc, token, latest) {
  const e = await logsRpc.request('eth_getLogs', [
    { address: token, fromBlock: hex(latest - BigInt(spec.holderLogWindow)), toBlock: hex(latest), topics: [spec.transferTopic] },
  ]);
  const logs = e.result ?? [];
  for (const log of logs.reverse()) {
    const to = `0x${log.topics[2].slice(26)}`;
    if (!/^0x0{40}$/.test(to)) return { holder: to, logsSeen: logs.length };
  }
  return { holder: null, logsSeen: logs.length };
}

/** Decodes the CorporateAction-style log (id, kind, url strings) seen next to multiplier updates. */
function corporateAction(logs) {
  const log = logs.find((l) => l.topics[0] === spec.topics.CorporateAction);
  if (!log) return null;
  const [id, kind, url] = decodeAbiParameters(parseAbiParameters('string, string, string'), log.data);
  return { id, kind, url, emitter: `0x${log.topics[1].slice(26)}`, tx: log.transactionHash };
}

async function vectorFor(rpc, logsRpc, token, latest) {
  const created = await firstTrue(0n, latest, async (b) => (await multiplierAt(rpc, token.address, b)) !== null);
  const initial = await multiplierAt(rpc, token.address, created.block);
  const current = await multiplierAt(rpc, token.address, latest);
  const v = {
    symbol: token.symbol,
    address: token.address,
    firstBlock: Number(created.block),
    initialMultiplier: initial.toString(),
    currentMultiplier: current.toString(),
    bisectionCalls: created.steps,
    changes: [],
  };
  if (initial === current) return v;
  const first = await firstTrue(created.block, latest, async (b) => (await multiplierAt(rpc, token.address, b)) !== initial);
  const last = await firstTrue(created.block, latest, async (b) => (await multiplierAt(rpc, token.address, b)) === current);
  v.bisectionCalls += first.steps + last.steps;
  const points = first.block === last.block ? [first.block] : [first.block, last.block];
  for (const b of points) {
    const before = await multiplierAt(rpc, token.address, b - 1n);
    const after = await multiplierAt(rpc, token.address, b);
    const logs = (await logsRpc.request('eth_getLogs', [{ address: token.address, fromBlock: hex(b), toBlock: hex(b) }])).result ?? [];
    const blk = (await rpc.request('eth_getBlockByNumber', [hex(b), false])).result;
    const topics = logs.map((l) => l.topics[0]);
    v.changes.push({
      block: Number(b),
      timestamp: new Date(Number(BigInt(blk.timestamp)) * 1000).toISOString(),
      before: before.toString(),
      after: after.toString(),
      knownTopicsInBlock: Object.entries(spec.topics).filter(([, t]) => topics.includes(t)).map(([n]) => n),
      topicsInBlock: [...new Set(topics)],
      corporateAction: corporateAction(logs),
    });
  }
  v.multipleChanges = first.block !== last.block;
  return v;
}

async function main() {
  const measuredAt = new Date().toISOString();
  const selectors = checkSelectors();
  const { tokens, pages } = await fetchAllTokens(spec.coinbaseApi);
  const chains = await fetchChains(spec.coinbaseApi);
  const base = chains.find((c) => c.chainId === String(spec.chainId));
  const minted = tokens.filter((t) => t.first_mint_date);

  const rpc = createRecorder(spec.rpc.primary);
  const logsRpc = createRecorder(spec.rpc.logs);
  const chainId = Number(BigInt((await rpc.request('eth_chainId')).result));
  if (chainId !== spec.chainId) throw new Error(`chainId ${chainId}`);
  const latest = BigInt((await rpc.request('eth_blockNumber')).result);
  const L = hex(latest);

  const ref = minted.find((t) => t.symbol === spec.referenceSymbol);
  const refAddr = ref.contract_address;
  const code = (await rpc.request('eth_getCode', [refAddr, L])).result;
  const decimals = dec('decimals', await rpc.call(refAddr, enc('decimals'), L));
  const readOne = async (fn) => dec(fn, await rpc.call(refAddr, enc(fn), L)).toString();
  const refState = {
    multiplier: await readOne('multiplier'),
    uiMultiplier: await readOne('uiMultiplier'),
    newUIMultiplier: await readOne('newUIMultiplier'),
    effectiveAt: await readOne('effectiveAt'),
  };

  // One aggregate3 reads multiplier() for every minted token at the same block.
  const res = await aggregate(rpc, minted.map((t) => ({ target: t.contract_address, allowFailure: true, callData: enc('multiplier') })), L);
  const multipliers = minted.map((t, i) => ({
    symbol: t.symbol,
    address: t.contract_address,
    ok: res[i].success,
    multiplier: res[i].success ? dec('multiplier', res[i].returnData).toString() : null,
  }));
  const notOne = multipliers.filter((m) => m.ok && BigInt(m.multiplier) !== WAD)
    .sort((a, b) => (BigInt(b.multiplier) > BigInt(a.multiplier) ? 1 : -1));

  // A contract (Multicall3) can read balanceOf on the precompile.
  // Holder reads prove the mechanism only; they are left out of the fixture so no third-party address is stored.
  const mark = { archive: rpc.calls.length, logs: logsRpc.calls.length };
  const { holder, logsSeen } = await findHolder(logsRpc, refAddr, latest);
  let holderRead = null;
  if (holder) {
    const r = await aggregate(rpc, [
      { target: refAddr, allowFailure: false, callData: enc('balanceOf', [holder]) },
      { target: refAddr, allowFailure: false, callData: enc('balanceOfUI', [holder]) },
    ], L);
    holderRead = {
      balanceOf: dec('balanceOf', r[0].returnData).toString(),
      balanceOfUI: dec('balanceOfUI', r[1].returnData).toString(),
    };
  }

  rpc.calls.splice(mark.archive);
  logsRpc.calls.splice(mark.logs);

  const picks = [ref.symbol, ...notOne.map((m) => m.symbol).filter((s) => s !== ref.symbol).slice(0, spec.extraVectors)];
  const vectors = [];
  for (const sym of picks) {
    const m = multipliers.find((x) => x.symbol === sym);
    vectors.push(await vectorFor(rpc, logsRpc, { symbol: sym, address: m.address }, latest));
  }

  const summary = {
    measuredAt,
    latestBlock: Number(latest),
    rpc: spec.rpc,
    chainId,
    coinbase: {
      records: tokens.length,
      pages,
      withFirstMintDate: minted.length,
      withNavPrice: tokens.filter((t) => t.nav_price !== undefined && t.nav_price !== null && t.nav_price !== '').length,
      chain: base,
    },
    reference: { symbol: ref.symbol, address: refAddr, code, decimals, ...refState },
    multicall3BalanceOf: { holderFoundFromTransferLogs: holder !== null, logsSeen, ...holderRead },
    multiplierNotOne: notOne.map((m) => ({ symbol: m.symbol, multiplier: m.multiplier })),
    aggregate3Failures: multipliers.filter((m) => !m.ok).map((m) => m.symbol),
    vectors,
    rpcCalls: { archive: rpc.calls.length, logs: logsRpc.calls.length },
    rpcThrottled: { archive: rpc.throttled(), logs: logsRpc.throttled() },
  };

  // Transfer logs in change blocks belong to unrelated holders: keep only the multiplier/corporate-action logs.
  for (const c of logsRpc.calls) {
    if (Array.isArray(c.result)) c.result = c.result.filter((l) => l.topics[0] !== spec.transferTopic);
  }

  const ev = join(root, 'evidence');
  mkdirSync(join(ev, 'fixtures'), { recursive: true });
  writeFileSync(join(ev, 'vectors.json'), `${JSON.stringify(summary, null, 2)}\n`);
  writeFileSync(join(ev, 'fixtures', 'rpc-spike.json'), `${JSON.stringify({ measuredAt, archive: { url: rpc.url, calls: rpc.calls }, logs: { url: logsRpc.url, calls: logsRpc.calls } })}\n`);
  writeFileSync(join(ev, 'fixtures', 'coinbase-tokens.json'), `${JSON.stringify({ measuredAt, tokens: tokens.map(trimToken), chains }, null, 1)}\n`);

  const next = {
    ...cfg,
    chainId: spec.chainId,
    rpc: spec.rpc,
    multicall3: spec.multicall3,
    coinbaseApi: spec.coinbaseApi,
    coinbaseChain: base && { policyRegistry: base.policyRegistry, supplyManager: base.supplyManager, factory: base.factory },
    b20: { code, decimals: Number(decimals), multiplierScale: WAD.toString() },
    selectors,
    topics: spec.topics,
    verified: { at: measuredAt, block: Number(latest), by: 'scripts/spike/spike.mjs' },
  };
  writeFileSync(cfgPath, `${JSON.stringify(next, null, 2)}\n`);
  console.log(JSON.stringify({ latest: Number(latest), code, decimals: Number(decimals), notOne: notOne.length, calls: rpc.calls.length + logsRpc.calls.length }));
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
