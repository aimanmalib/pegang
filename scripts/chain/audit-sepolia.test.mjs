import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize, parseArgs } from './audit-sepolia.mjs';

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
