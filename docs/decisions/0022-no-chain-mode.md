# 0022: No-chain mode with a preview card

Status: accepted (2026-11-22, PK2)

## Context
PRD 3.3 sets a no-chain mode when the `deployer` wallet has no ETH on Base at Sunday 22 Nov 12:00 MYT (04:00 UTC). The balance
was measured as 0 wei at 04:11 UTC on two public RPCs (mainnet.base.org block 60651633, base-rpc.publicnode.com block 60651636).
In this mode the contracts stay tested but undeployed, the chain parts of the Holder Pass, notices, receipts and clubs wait, and the
site stays read-only with a "preview" card that carries no proof mark. The PRD does not say what the preview card looks like.

## Decision
- `GET /card/preview.png?lang=en|ms` renders a card with the issued card's layout (`apps/api/src/pass/card.ts`, one shared
  `layout`), filled with example symbols from `limits.json pass.preview_symbols` and the `card.preview` text in `config/i18n`.
  It has no address, no pass number, no block number and no onchain proof line; the frame uses the rule colour instead of the
  accent the issued card uses, and the line where the proof sits says it is a preview and not on Base.
- The route answers 404 as soon as contracts are configured, so the preview cannot appear next to real passes.
- `/pass` shows the preview card under the existing "not live" notice, with a caption that the contracts are tested but not
  deployed. `flags.json` stays as it is: `mint_ui`, `inbox`, `receipts` and `notices_onchain` off.
- If funds arrive before Monday 30 Nov, one slice deploys the contracts and turns the chain parts on (PRD 3.3); the preview
  route then disappears by itself.

## Reverting
Remove the `/card/preview.png` route and the figure in `apps/web/src/pages/Pass.tsx`; the issued card is unchanged.
