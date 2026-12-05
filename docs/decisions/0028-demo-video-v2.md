# 0028: Demo video v2 without contracts on chain

Status: accepted (2026-12-05, H6)

## Context
Video v1 (ADR 0020) named numbers that went stale (holder count, token count), spent its first seconds on text only, and showed the agent as
a grid of symbols. The v2 storyboard opens on a real agent notice, measures every number on the recording day, and has a scene for the
Holder Pass, an on-chain notice and a receipt once the contracts are live. On 5 Dec 2026 the deployer wallet on Base mainnet still had no
gas, so that scene cannot be filmed yet.

## Decision
- Same method as v1: real captures of the live site, a stage where every frame is a function of time, narration in the builder's cloned
  voice, and events tied to spoken words. Lines whose text did not change keep the v1 takes (cached by text hash).
- Scene 5 is Ask Pegang: one factual SNDKc question and one "should I buy" question, both captured live through the Ask page
  (`tangkap.py` allows exactly that POST). The answer is shown as returned; the stage highlights its sources and the decline.
- No testnet scene: the Base Sepolia twin (H5) was dropped because every faucet found needs an account or an identity score.
- Numbers on screen come from `work/aset/live.js`, written by `tangkap.py` at capture time; the end card shows `disclaimer.full`
  from `config/i18n/en.json` for about 11 s after the narration ends (the v1 shortcut in ADR 0020 is retired).
- The token page scene from v1 is cut to keep the film near 90 s.

## Consequences
When the contracts go live, scene 5 is filmed again with the pass, notice and receipt (and the Basescan transaction with the builder code)
before the final submission package. Recapturing changes the numbers, so the hook line is regenerated with them.
