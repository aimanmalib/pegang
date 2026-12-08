# 0037: One onchain transaction per agent notice on Base Sepolia

Status: accepted (2026-12-08, SP4b)

## Context
The agent records notices (multiplier changes, new tokens, pauses) off chain. On Base Sepolia (testnet) each new notice
should also be posted to `PegangAgent.post` (KP22): exactly one transaction per real notice, no back-fill of notices
recorded before the switch, no repeats, and the ERC-8021 builder-code suffix on every transaction. These transactions are
agent work. They are never added to user counts (KP28). A process can die between sending a transaction and saving its
txid. Sending again after a restart would post the same notice twice.

## Decision
- `pegang-agent` builds a poster only when `flags.json notices_onchain` is on, `config/sepolia.json` has the agent
  contract, and `PEGANG_SEPOLIA_ATTESTER_KEY` belongs to `sepolia.json attester`. Otherwise notices stay off chain and the
  reason is logged.
- Only notices with id >= `sepolia.json noticesOnchainFromId` are sent. Notices recorded while the switch was off keep the
  `offchain` status and are never sent.
- A send journal (`notice_sends`) holds the intent (notice id, chain id, uri) before the transaction, and the txid as soon
  as the node accepts it. The notice is marked posted, with the chain id, after one confirmation.
- Before sending anything new, each open intent is reconciled. A `Notice` log with the same uri (filtered by the indexed
  token and kind, read from the chain head stored with the intent less `agent.log_margin_blocks`, in pages of
  `agent.log_page_blocks`) marks the notice posted without
  a new transaction. A transaction the node reports as reverted drops the intent. So does no transaction and no log after
  `agent.reconcile_grace_s`. The notice can then be sent once more. A pending or unconfirmed transaction waits.
- The daily cap is the lower of `agent.notices_per_day` and `agent.onchainPerDay`.
- `/n/<id>`, `/api/notices` and `/v1/notices` carry `network` (`base-sepolia` or `base`). Base Sepolia notices link to the
  Base Sepolia explorer and are labelled "Base Sepolia (testnet)".
- `scripts/chain/audit-sepolia.mjs` reads the mirror contracts' own logs: notices (with unique uri and hash), passes, and
  active follows. It reports distinct users (holders plus active followers, project wallets excluded) apart from agent
  notices, and counts any event caused by a project wallet as `projectHits`.

## Consequences
- The agent and the API relay send from the same Sepolia attester key. If both send at once, one transaction can fail on
  its nonce. The notice then goes through the grace period and is sent once later. Passes and follows are unaffected.
- A notice whose transaction is lost waits up to `reconcile_grace_s` before it is sent again.
- Rollback: set `notices_onchain` off. Notices are recorded off chain again, and the journal and chain id column stay in
  place. The column is added with `ALTER TABLE ... ADD COLUMN`, so no rows are rebuilt.

## Amendment (8 Dec 2026, after review)

- `sepolia.base.org` refuses `eth_getLogs` over 200 blocks (measured: a 201-block range answers `[]`, a wider one is
  refused). `log_page_blocks` is 200, so every page is within the limit, for the agent and for `audit-sepolia.mjs`.
- `notice_sends.from_block` stores the head read just before the send (column added in place; older rows are null and
  fall back to `deployBlock`). The search covers only the blocks since the intent, not the whole history.
- A log read that fails throws before anything new is sent: the intent stays open and the notice is never sent twice.
  Notices still waiting on an earlier intent count against the daily cap.

