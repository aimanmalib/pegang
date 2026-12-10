# 0067. Mini app notifications verified without a keyed service

Date: 2026-12-10. Status: accepted (J2m). Supersedes the "push notifications" exclusion of PRD §3.2 for mini app client
notifications only (owner work order #6817); browser push stays out of scope.

## Context

A Base App or Farcaster user who opens Pegang as a mini app (ADR 0057) can add it and allow notifications. The host then
posts signed events to the app's `webhookUrl` and gives a notification URL and token per user. Most guides verify those
events with a Neynar API key. The project has no Neynar or Farcaster account and must not create one.

## Decision

- `POST /miniapp/webhook` (`config/miniapp.json webhook_path`) accepts the four events of the mini app specification
  (`miniapp_added`, `notifications_enabled`, `notifications_disabled`, `miniapp_removed`) as a JSON Farcaster Signature.
  `apps/api/src/miniapp/jfs.ts` checks the Ed25519 signature over `header.payload` with `node:crypto`. Only then
  `keys.ts` reads `KeyRegistry.keyDataOf(fid, key)` on OP Mainnet through the public RPC in config: active means state 1
  (added) and key type 1 (Ed25519). Nothing keyed and no account is involved. A failed read answers 503, so the host retries.
- A notification URL must be https on a host in `notify.notification_hosts`; anything else is refused at the webhook and
  again before each send. Without that check, anyone with an app key could make the server post to an address they chose.
- Following happens in the app, by fid. The web page asks the host for a Quick Auth token (`sdk.quickAuth.fetch`), and
  `quick-auth.ts` checks it as RS256 against the issuer's public JWKS (`auth.farcaster.xyz/.well-known/jwks.json`):
  `iss`, `aud` = this host name, `exp`. Routes: `GET /miniapp/me`, `POST /miniapp/follows {symbol, on}` and
  `DELETE /miniapp/me`, which deletes every row stored for the fid. `miniapp_removed` or `notifications_disabled` drops that
  host's token. No wallet is linked, so no address is stored.
- Storage is its own file, `miniapp.db`: (fid, app key, url, token), (fid, token address), a per day send count and one
  cursor. No IP, name or wallet.
- Sending: every `limits.json miniapp_notify.poll_s` the API reads notices after the cursor. The first pass only records
  the newest id. Kinds come from `miniapp_notify.kinds` (the same as the wallet feed). Each notice is posted to each host as
  `{notificationId: "pegang-notice-<id>", title, body, targetUrl: /t/<symbol>, tokens}` with at most 100 tokens per
  request. Title is `miniapp.notifyTitle`; body is the notice title from `config/i18n`. Tokens the host reports invalid are
  deleted, and a fid gets at most `per_fid_per_day` notifications per UTC day.
- Everything sits behind `flags.json miniapp_notify` (off in this change; J2n turns it on with a deploy). While it is off,
  the manifest has no `webhookUrl`, the routes are not registered, `/api/meta miniappNotify` is false and the token page
  does not load the block. While it is on, `connect-src` also allows the Quick Auth issuer.
- The token page block (`MiniappNotices.tsx`) loads in its own chunk and renders only when `sdk.isInMiniApp()` is true. It
  reuses the pass and follow button styles. Text is in `config/i18n` `miniapp.notify*` (EN + BM).

## Consequences

- Hosts not on the allowed list cannot register a token; adding one is a config change.
- If the issuer's JWKS or the OP Mainnet RPC is down, follow and event requests answer 503 and the client retries. The
  feeds keep working.
- Undo: `miniapp_notify` false. Stored rows stay until a user removes the app or asks for deletion; deleting `miniapp.db`
  removes them all.
