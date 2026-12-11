# 0072 mcp.so has a free review path; it goes to the hand lane

Date: 2026-12-11. Status: accepted.

Supersedes: 0071 (the mcp.so line only).

## Context

ADR 0071 skipped mcp.so as "only a paid USD 69 listing". That reading came from the server-rendered text of
`https://mcp.so/submit`, which shows the paid option. The same page's meta description says "Choose free review or publish
immediately with Premium", and the submit bundle offers a "Free submission: queued review · nofollow link · no badge". So the
reason recorded in 0071 was wrong.

Measured on 2026-12-11 16:09 UTC with plain GET requests:

- Submitting without a session redirects to `/sign-in` (event `submit_signin_required`), so the free path needs a sign-in.
- `https://mcp.so/api/config/public` returns `github_auth_enabled: "true"` and `google_auth_enabled: "true"`. The sign-in page
  shows GitHub and Google buttons next to the email form.

## Decision

- mcp.so is no longer skipped. One free submission (type remote server, the same listing text as the other directories, no
  repository) goes to the owner's hand lane as item `mcp-mcpso`, signed in with the existing GitHub login `aimanmalib`.
- The paid option is never used. If the sign-in asks for a new email and password account, an invite code, a phone number or a
  payment, the hand lane skips mcp.so and the reason replaces the row in `evidence/mcp-directories.md`.
- The evidence row says "pending" until the listing page returns HTTP 200 with Pegang on it. A queued review is not "listed".

## Consequences

Pegang may appear on mcp.so only after their review, which can be after the submission deadline. Undo: mark the item skipped
and restore a skip row with the measured reason.
