# 0002: Workspace and toolchain

Date: 2026-11-15. Status: accepted.

## Context

The PRD fixes the stack (pnpm workspaces, Node 22, strict TypeScript, Fastify, viem, better-sqlite3, Vite, React, wagmi,
Foundry with Solidity 0.8.28 and OpenZeppelin v5) but leaves versions, test layout and the gate script shape open.

## Decision

- Workspaces: `apps/api` (package `api`) and `apps/web` (package `web`). Root holds lint, the repository-wide tests in
  `tests/` (i18n parity, fixed disclaimer, forbidden phrases, config shape) and the spike replay.
- TypeScript 6.0.3, not 7.x: typescript-eslint 8.72 declares `typescript <6.1.0` as its peer range.
- Runtime libraries (Fastify, better-sqlite3, wagmi) are added in the slice that first uses them, so the lockfile only carries
  code that runs.
- Foundry dependencies are git submodules pinned to tags: forge-std v1.17.0, OpenZeppelin Contracts v5.7.0
  (`contracts/foundry.lock` records the tags). Solidity 0.8.28, optimizer 200 runs.
- `scripts/gerbang-ujian.sh` is the single heavy gate: lint, typecheck, offline unit tests, spike replay, web build,
  `forge build` + `forge test`, and line coverage of `contracts/src` against `config/limits.json` `gate.contractLineCoverageMinPct`
  (skipped while `src/` has no contracts). It unsets inherited `GIT_*` variables first.
- Forbidden phrases, exempt key prefixes and scanned paths live in `config/limits.json` `language`; the test reads them.

## Rollback

Each choice is local to one file: versions in `package.json` files, submodule tags via `forge install <dep>@<tag>`, thresholds in
`config/limits.json`.
