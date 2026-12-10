# 0060: Combined Sampul + Sharefeed Telegram message, held behind a config switch

Date: 2026-12-10
Status: accepted

## Context

Plan row J4h asks for one combined message about the builder's two other Quest entries (Sampul, Sharefeed) in each partner
Telegram group where the Pegang message was already sent, at least 24 hours later. The standing project rule (KP31, kept by
the later amendments) is one Telegram message per community for the whole Quest, with no second message to any group. The
J4h amendment does not name an exception to that rule.

## Decision

- The message text lives in `config/bip.json distribution.telegramOthers` (572 characters, limit 600) with the required links
  (`sampul.sasateguh.com`, `sharefeed.sasateguh.com`), the label `testnet only`, and no Pegang link.
- `node scripts/bip/distribution.mjs telegram-others` runs the same checks as the community message (length, handles,
  forbidden phrases, claim and incentive patterns, build-method mentions) plus the required and excluded strings, and lists
  the eligible communities from `docs/bip/log.json`: a Pegang message at least `minHoursAfter` old, no `telegram-others`
  entry yet, not skipped (`telegram:` or `telegram2:` channel).
- `secondMessageAllowed` is `false`, so the command reports the text as held (exit 1). No hand-lane task is queued until the
  plan names the exception; turning the switch on is a one-line config change.
- A sent message is logged as kind `telegram-others` with `community`, `messageId`, `sentAt`.

## Rollback

Delete `distribution.telegramOthers` and the `telegram-others` command; the log has no such entries.
