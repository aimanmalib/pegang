# 0046: README video line and post list are generated

Status: accepted (9 Dec 2026)

## Context
The Build in public criterion asks for dated progress posts. The README said it linked no published post, and the demo video was only
in the submission form text. Links written by hand drift from what was posted and can point at a post that does not exist.

## Decision
- `scripts/bip/readme-bip.mjs` writes two marked blocks in README.md and README.ms.md: the demo video link on the line after the title
  (`<!-- video:start -->…<!-- video:end -->`, inline so the brand line stays in the header window) and a dated list of published posts
  (`<!-- bip:start -->` / `<!-- bip:end -->`).
- Sources: `config/bip.json readme.demoVideo` (Loom url and length) and the posts with status `sent` and a `url`, then `submissionPost`
  when it has a url. A sent post without a recorded url is left out rather than guessed. Labels are `config/i18n/{en,ms}.json readmeBip`.
- `scripts/bip/readme-bip.test.mjs` (in `pnpm test:bip`) fails when a README block differs from the script output or when the bip block
  holds an x.com link that config/bip.json does not record as sent.
- Each time a post is recorded in config/bip.json, the script is run and both READMEs are committed with it.

## Rollback
Delete the two marker blocks, the README section and the script with its test; config `readme` and i18n `readmeBip` can stay unused.
