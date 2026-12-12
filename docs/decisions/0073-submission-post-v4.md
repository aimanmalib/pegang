# 0073: The v4 video post becomes the submission post

Date: 2026-12-12

## Context

The submission post of 9 Dec (status 2130664564530520267) carried demo video v3. Progress post n 14 was queued to carry video v4 as a
second post of the day. The final round of review asked for the submission post itself to show the current video, so the queued item
went out on 12 Dec 03:31:45Z as the submission post (`@buildonbase`, `#StocksMaxxing`, video v4), not as a progress post.

## Decision

- `config/bip.json submissionPost` points at the v4 post. The 9 Dec post moves to `submissionPost.earlier` with its time, so records that
  answered it stay valid.
- Post n 14 is `skipped` with the reason; it is not counted as a progress post and is not one of the top three posts in the form.
- The distribution test accepts a Showcase reply under the current or an earlier submission post, sent after that post.
- A pin item for the v4 post is queued for the manual lane; pinning replaces the old pin.

## Rollback

Put the 9 Dec url back as `submissionPost.url` and rerun `node scripts/bip/readme-bip.mjs` and `node scripts/hantar/fill.mjs`.
