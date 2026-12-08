# 0043: Demo video v3, the agent as the lead, with the Base Sepolia contracts

Status: accepted (2026-12-08, TM6a). Supersedes the "no testnet scene" and end-card label points of 0028.

## Context
Video v2 (ADR 0028) was filmed before any contract was deployed and carried a voice label on its end card. Since then the contracts run
on Base Sepolia (ADR 0035, 0038), the agent writes each new notice from id `noticesOnchainFromId` on to its contract there (ADR 0037),
and other agents can read Pegang over MCP (ADR 0042). Public material no longer carries a voice label (W1). On 8 Dec 2026 no Holder
Pass has been taken by a real wallet on Base Sepolia, and no notice newer than the start id exists yet, so neither can be filmed from
the live chain.

## Decision
- Same method as v2 (live captures, a stage where every frame is a function of time, the same narration voice, events tied to words).
  Lines whose text did not change keep their earlier takes; new takes: hook (holders read on the recording day), `rantai`, `pas`, `api3`.
- On-chain scene (`rantai`): the input of a real Pegang transaction on Base Sepolia (setAttester, read from the public RPC at capture
  time, `tangkap.py` checks it ends with `config/sepolia.json builderSuffix`), with the builder-code suffix lit, and the notice
  contract address. It shows how notices are written, not a count.
- Holder Pass scene (`pas`): screens of `e2e/pass_relay.py` run against the mirror contracts on a local anvil chain. The stage labels
  them "Test run on a local chain (anvil)" above the browser, the URL bar shows `localhost`, and the narration says so. No pass is made
  on a public network for the video, with a project wallet or any other.
- API scene names the MCP server and its tool names from `content/api/mcp.json`.
- End card: no voice label; one line of numbers read at capture time (tokens monitored, notices recorded since the first one, read date).
- Capture requests carry `x-pegang-measure: 1`, so recording is never counted as use.
- Frames are rendered through `berat` (host route with a memory and CPU cap: the stage needs Python Playwright, which the pool images
  do not have); the loudness pass (`finish.sh`) runs through `berat --resepi ffmpeg`.

## Consequences
When a real wallet takes a pass or the first on-chain notice is posted, the `pas` and `rantai` scenes can be filmed from the live chain
and those two lines regenerated. Measurements of the render: `evidence/video-v3.md`.
