import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize, parseArgs, pagedLogs, audit } from './audit-sepolia.mjs';

const W = (n) => `0x${String(n).padStart(40, '0')}`;
const T1 = W('a1');
const T2 = W('b2');

test('summarize counts notices apart from users and dedups uri and hash', () => {
  const r = summarize({ notices: [{ dataHash: '0xAA', uri: 'u/1' }, { dataHash: '0xaa', uri: 'u/1' }, { dataHash: '0xbb', uri: 'u/2' }], passes: [], follows: [] }, []);
  assert.deepEqual([r.notices, r.uniqueUri, r.uniqueHash, r.distinctUsers], [3, 2, 2, 0]);
});

test('users = holders union active followers; unfollow removes; project wallets excluded and counted as hits', () => {
  const ev = (eventName, follower, token, blockNumber, logIndex) => ({ eventName, follower, token, blockNumber, logIndex });
  const r = summarize(
    {
      notices: [],
      passes: [{ holder: W(1) }, { holder: W(2) }, { holder: W(9) }],
      follows: [
        ev('Unfollowed', W(3), T1, 20n, 0), // later than the follow below: given out of order on purpose
        ev('Followed', W(3), T1, 10n, 0),
        ev('Followed', W(4), T1, 10n, 1),
        ev('Followed', W(4), T2, 11n, 0),
        ev('Unfollowed', W(4), T2, 12n, 0),
        ev('Followed', W(1), T2, 13n, 0),
        ev('Followed', W(9).toUpperCase().replace('0X', '0x'), T1, 14n, 0),
      ],
    },
    [W(9)],
  );
  assert.deepEqual(
    { passes: r.passes, holders: r.holders, followers: r.followers, distinctUsers: r.distinctUsers, projectHits: r.projectHits },
    { passes: 2, holders: 2, followers: 2, distinctUsers: 3, projectHits: 2 },
  );
});

test('parseArgs reads flags and refuses unknown ones', () => {
  assert.deepEqual(parseArgs(['--json', '--rpc', 'http://x', '--from-block', '5']), { json: true, rpc: 'http://x', 'from-block': '5' });
  assert.throws(() => parseArgs(['--nope']));
  assert.throws(() => parseArgs(['--rpc']));
});

test('pagedLogs keeps block order, stays within page size and never exceeds the concurrency bound', async () => {
  let inFlight = 0;
  let peak = 0;
  const seen = [];
  const client = {
    async getLogs({ fromBlock, toBlock }) {
      assert.ok(toBlock - fromBlock + 1n <= 200n, 'page wider than 200 blocks');
      seen.push([fromBlock, toBlock]);
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, Number(toBlock % 7n)));
      inFlight--;
      return [{ blockNumber: fromBlock }];
    },
  };
  const logs = await pagedLogs(client, { address: W(1), abi: [], fromBlock: 1000n, toBlock: 3150n, page: 200n, concurrency: 4 });
  assert.equal(seen.length, 11);
  assert.ok(peak <= 4 && peak > 1, `peak ${peak}`);
  assert.deepEqual(logs.map((l) => l.blockNumber), Array.from({ length: 11 }, (_, i) => 1000n + 200n * BigInt(i)));
  assert.deepEqual(seen.find(([f]) => f === 3000n), [3000n, 3150n]);
});

test('audit falls back to the next host when one fails or answers another chain, and names the host it used', async () => {
  const skipped = [];
  const read = async (h) => {
    if (h.url === 'http://down') throw new Error('HTTP 503\nbody');
    if (h.url === 'http://mainnet') return { chainId: 8453, toBlock: 9n, agentLogs: [], passLogs: [] };
    return { chainId: 84532, toBlock: 9n, agentLogs: [{ args: { dataHash: '0x01', uri: 'n/1' } }], passLogs: [{ eventName: 'PassIssued', args: { holder: W(5) } }] };
  };
  const hosts = ['http://down', 'http://mainnet', 'http://ok'].map((url) => ({ url, pageBlocks: 200, concurrency: 1 }));
  const r = await audit({ hosts, agent: W(1), pass: W(2), fromBlock: 0n, expectChainId: 84532, projectWallets: [], read, onSkip: (u, why) => skipped.push([u, why]) });
  assert.deepEqual(skipped, [['http://down', 'HTTP 503'], ['http://mainnet', 'chain 8453, expected 84532']]);
  assert.deepEqual([r.rpc, r.notices, r.distinctUsers, r.toBlock], ['http://ok', 1, 1, '9']);
  await assert.rejects(audit({ hosts: hosts.slice(0, 2), agent: W(1), pass: W(2), fromBlock: 0n, expectChainId: 84532, projectWallets: [], read }), /no log host answered/);
});
