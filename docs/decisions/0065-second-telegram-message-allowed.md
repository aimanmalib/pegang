# 0065: The combined Sampul + Sharefeed Telegram message is allowed once per group

Date: 2026-12-10
Status: accepted
Supersedes: 0060 (the "held" part only)

## Context

ADR 0060 kept the combined message behind `secondMessageAllowed: false` because the standing rule was one Telegram message
per community for the whole Quest. Plan amendment #6992 now names a single exception for row J4h: in a group that already
has the Pegang message, exactly one more message, the combined Sampul + Sharefeed text, at least 24 hours later.

## Decision

- `config/bip.json distribution.telegramOthers.secondMessageAllowed` is `true`. At most two messages per group for the whole
  Quest (Pegang, then the combined one). No third message, no replies, no edits, no deletions by the machine.
- `mustExclude` also refuses `launch`, `feel.cash`, `coin` and `airdrop`: the combined text names no token launch or tradable
  coin (one partner group asked members not to advertise launches).
- A hand-lane task `tg2-<community>` is created only for a community that `node scripts/bip/distribution.mjs telegram-others`
  lists as eligible, with a start time no later than 2026-12-12T16:00Z. The hand session reads the group rules, pinned
  messages and the messages since our Pegang message first; a link ban, a moderator warning to us, our message removed, or a
  read-only group means skip, logged as kind `skipped`, channel `telegram2:<community>`.
- A sent message is logged as kind `telegram-others` with `community`, `messageId`, `sentAt`.

## Rollback

Set `secondMessageAllowed` back to `false`: the command reports the text as held and no new task is created. Messages already
sent stay; removing them is the owner's call.
