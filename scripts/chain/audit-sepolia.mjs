// Audit of the Base Sepolia (testnet) mirror contracts from their own logs (SP4b, KP24): agent notices, Holder Passes and
// token follows, read from deployBlock in pages. Users are distinct wallets with a pass or an active follow; project
// wallets (config/sepolia.json projectWallets) are excluded and every event they cause is counted in projectHits.
// Agent notices are agent work, reported apart and never added to users.
//
// Usage: node scripts/chain/audit-sepolia.mjs [--json] [--rpc URL] [--agent ADDR] [--pass ADDR] [--from-block N]
//                                             [--project ADDR,ADDR] [--page N]
// Defaults: config/sepolia.json (rpc, agent, pass, deployBlock, projectWallets) and limits.json agent.log_page_blocks.
// Read only: no key, no transaction.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, http, parseAbi } from 'viem';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

export const AGENT_EVENTS = parseAbi([
  'event Notice(uint256 indexed id, address indexed token, uint8 indexed kind, bytes32 dataHash, string uri)',
]);
export const PASS_EVENTS = parseAbi([
  'event PassIssued(address indexed holder, uint256 indexed tokenId, uint256 mainnetBlock, bytes32 consentHash)',
  'event Followed(address indexed follower, address indexed token, bytes32 consentHash)',
  'event Unfollowed(address indexed follower, address indexed token)',
]);

const order = (a, b) => (a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1);

/**
 * Pure summary of decoded logs. `notices`: [{ dataHash, uri }]; `passes`: [{ holder }]; `follows`: Followed/Unfollowed
 * logs in any order with { eventName, follower, token, blockNumber, logIndex }. Addresses compare lower-case.
 */
export function summarize({ notices, passes, follows }, projectWallets) {
  const project = new Set(projectWallets.map((a) => a.toLowerCase()));
  let projectHits = 0;
  const holders = new Set();
  let passCount = 0;
  for (const p of passes) {
    const h = p.holder.toLowerCase();
    if (project.has(h)) { projectHits++; continue; }
    passCount++;
    holders.add(h);
  }
  const active = new Map();
  for (const f of [...follows].sort(order)) {
    const who = f.follower.toLowerCase();
    if (project.has(who)) { projectHits++; continue; }
    active.set(`${who}:${f.token.toLowerCase()}`, f.eventName === 'Followed');
  }
  const followers = new Set([...active].filter(([, on]) => on).map(([k]) => k.split(':')[0]));
  const users = new Set([...holders, ...followers]);
  return {
    notices: notices.length,
    uniqueUri: new Set(notices.map((n) => n.uri)).size,
    uniqueHash: new Set(notices.map((n) => n.dataHash.toLowerCase())).size,
    passes: passCount,
    holders: holders.size,
    followers: followers.size,
    distinctUsers: users.size,
    projectHits,
  };
}

/** Logs of `abi` events at `address` from `fromBlock` to `toBlock`, in pages of `page` blocks. */
export async function pagedLogs(client, { address, abi, fromBlock, toBlock, page }) {
  const out = [];
  for (let start = fromBlock; start <= toBlock; start += page) {
    const end = start + page - 1n < toBlock ? start + page - 1n : toBlock;
    out.push(...(await client.getLogs({ address, events: abi, fromBlock: start, toBlock: end, strict: true })));
  }
  return out;
}

export async function audit({ rpc, agent, pass, fromBlock, page, projectWallets }) {
  const client = createPublicClient({ transport: http(rpc, { retryCount: 2, timeout: 20_000 }) });
  const [chainId, toBlock] = await Promise.all([client.getChainId(), client.getBlockNumber()]);
  const [agentLogs, passLogs] = await Promise.all([
    pagedLogs(client, { address: agent, abi: AGENT_EVENTS, fromBlock, toBlock, page }),
    pagedLogs(client, { address: pass, abi: PASS_EVENTS, fromBlock, toBlock, page }),
  ]);
  const notices = agentLogs.map((l) => ({ dataHash: l.args.dataHash, uri: l.args.uri }));
  const passes = passLogs.filter((l) => l.eventName === 'PassIssued').map((l) => ({ holder: l.args.holder }));
  const follows = passLogs
    .filter((l) => l.eventName === 'Followed' || l.eventName === 'Unfollowed')
    .map((l) => ({ eventName: l.eventName, follower: l.args.follower, token: l.args.token, blockNumber: l.blockNumber, logIndex: l.logIndex }));
  return {
    chainId,
    agent,
    pass,
    fromBlock: fromBlock.toString(),
    toBlock: toBlock.toString(),
    ...summarize({ notices, passes, follows }, projectWallets),
    projectWalletsExcluded: projectWallets,
  };
}

export function parseArgs(argv) {
  const o = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') o.json = true;
    else if (['--rpc', '--agent', '--pass', '--from-block', '--project', '--page'].includes(a)) {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      o[a.slice(2)] = v;
    } else throw new Error(`unknown argument ${a}`);
  }
  return o;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const c = readJson('config/sepolia.json');
  const limits = readJson('config/limits.json');
  const projectWallets = args.project ? args.project.split(',').filter(Boolean) : c.projectWallets.map((w) => w.address);
  const opts = {
    rpc: args.rpc ?? c.rpc,
    agent: args.agent ?? c.agent,
    pass: args.pass ?? c.pass,
    fromBlock: BigInt(args['from-block'] ?? c.deployBlock),
    page: BigInt(args.page ?? limits.agent.log_page_blocks),
    projectWallets,
  };
  if (!opts.agent || !opts.pass) throw new Error('agent and pass addresses are required (config/sepolia.json or flags)');
  const r = await audit(opts);
  if (args.json) process.stdout.write(`${JSON.stringify(r)}\n`);
  else {
    console.log(`Base Sepolia (testnet) audit, chain ${r.chainId}, blocks ${r.fromBlock}-${r.toBlock}`);
    console.log(`users ${r.distinctUsers} (passes ${r.passes} from ${r.holders} holders, followers ${r.followers}); project wallets excluded: ${r.projectWalletsExcluded.length}, project hits ${r.projectHits}`);
    console.log(`agent notices (agent work, not users): ${r.notices}, unique uri ${r.uniqueUri}, unique hash ${r.uniqueHash}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`audit-sepolia: ${e.message}`);
    process.exit(1);
  });
}
