# 0062: Demo video v4

Status: accepted (2026-12-10)

## Context

Video v3 (ADR 0043) had two scenes that reviewers marked down. The on-chain scene showed the input of a `setAttester` transaction,
because no notice had been written on chain when it was captured. The Holder Pass scene was a test run on a local anvil chain,
labelled on screen. Since then the agent has written its first notice on Base Sepolia (notice 171, JNJc), and the live `/pass` page
records passes on Base Sepolia, with Base Account sign-in.

Making a pass with a project wallet to film the flow would make a pass on a public network that is not a real user. The entry rules
do not allow that, and passes on Base Sepolia are reported as usage.

## Decision

- On-chain scene: the input of the first notice transaction,
  `0x157c51463a0f17c2acb39d87928878661e3e5a65114443165e68317e98b1ffde` (notice 171, JNJc, Base Sepolia). `tangkap.py` asserts that it is
  sent to the notice contract and ends with the builder-code suffix. The panel names the notice, the block and the Blockscout path. A
  notice input is about ten times longer than a `setAttester` input, so long inputs use smaller type and longer rows.
- Holder Pass scene: the live `/pass` page captured as a visitor sees it, with no wallet connected. The camera moves from the
  network line ("Base Sepolia (testnet), balance checked on Base mainnet") to the connect step (Base Account or an existing wallet).
  The tag above the browser reads "no wallet connected, no pass made for this video". The narration describes the flow and no
  longer mentions a local chain. The anvil input (`--anvil`) is removed from `tangkap.py`.
- Numbers are read again on the recording day (NVDAc holders, tokens monitored, notices). Only the `hook2` and `pas` lines are
  recorded again, with the same voice. Scene times move so that the total length stays 115.6 s.
- Frames render through `berat` on the capped host route, as for v3, because frames need a browser. The ffmpeg finish runs through
  `berat --resepi ffmpeg`.

## Consequences

The video shows no pass being made. When a real user's pass exists, a later version can show it from the chain. v3 files stay in the
file drop as an archive. Measurements: `evidence/video-v4.md`.
