# 0031: Layered chain reads for the wallet page

Status: accepted (2026-12-07, JR1)
Supersedes: point 1 of ADR 0001 (archive state reads use `mainnet.base.org` only) and the "primary, then retries, then
fallbacks; archive without fallback" order of ADR 0005.

## Context
On 7 Dec `mainnet.base.org` answered HTTP 429 to this host. It was the primary for head and archive reads, so cold wallet lookups
waited through three back-off retries before a fallback was tried, archive reads had no fallback at all, and the wallet page
linked from the README showed "The chain could not be read just now" on phone and desktop. One call to one host also had no
time-out, so a hanging host held a request until the platform gave up.

Measured from the host the same day: `base-rpc.publicnode.com` answers head reads but refuses archive reads ("Archive requests require
a personal token"); `base.drpc.org` answers both; `1rpc.io/base` answers head reads but has pruned old state.

## Decision
- `config/mainnet.json rpc`: `primary` publicnode, `fallbacks` drpc, 1rpc, `mainnet.base.org` last; a separate `archive` list
  (drpc, then `mainnet.base.org`); `logs` unchanged.
- The shared queue (`engine/queue.ts`) walks the host list within one request: a host that fails (5xx, network, time-out after
  `limits.json rpc.timeout_ms`) hands the request to the next host at once. After a full failed round the queue backs off and starts
  again, up to `rpc.retries` rounds. A revert is still an answer and returns at once.
- House rule D11: a host that answers HTTP 403 or 429 rests for `rpc.host_cooldown_s` and is skipped meanwhile, for head and archive
  reads alike (one client per URL).
- The viem client used for signature checks and receipts uses viem's `fallback` transport over the same ordered list (`rank: false`).
  The position reads keep the repository's own minimal client, because the queue, the concurrency cap and the D11 cooldown live there.
- Last good read: `walletLookup` keeps the last successful position per wallet in process memory only, for
  `lookup.last_good_ttl_s`, at most `lookup.last_good_entries` wallets (oldest dropped first). When every host fails, `/api/w` and
  `/v1/wallet` answer 200 with that read plus `stale: true`, `asOfBlock` and `asOf`; the page shows "as of block N" / "setakat blok N".
  With no such read the answer is 503 with `Retry-After: lookup.retry_after_s`.
- The wallet page asks again by itself after a 503 or a network failure (`limits.json web.wallet_retries`, reported through
  `/api/meta`), says that it is reading again, and after the last try shows the reason and a "Read the chain again" button.

## Why memory and not SQLite
The plan line suggested the SQLite file. ADR 0019 keeps no lasting record of looked-up wallets, and the usage counter planned next
stores no addresses at all. A copy in process memory serves the case that matters (a node failing for minutes) and is gone at the next
restart. Config names follow the existing snake_case sections (`lookup.last_good_ttl_s`, `web.wallet_retries`).

## Going back
Set `rpc.primary` back and empty `fallbacks`/`archive` to the old hosts; set `web.wallet_retries.count` to 0 to stop automatic retries.
