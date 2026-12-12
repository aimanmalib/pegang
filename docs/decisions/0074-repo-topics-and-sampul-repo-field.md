# 0074: Repository topics for all three entries, and the Sampul repo field follows visibility

Date: 2026-12-12

## Context

The machine gate that may open the three entry repositories (Pegang, Sampul, Sharefeed) before judging checks that each
has at least three GitHub topics. All three had none. The Sampul form copy used at submission time always put the
Sourcify source link in the "Github Repo / technical docs link" field, even if the repository is public by then.
While checking that copy, its generator also failed: the Sampul repository now orders its top three progress posts
newest first, and the copy script matched only the old order, so it refused to write the copy.

## Decision

- Topics, chosen from measured GitHub topic usage (each used by at least 20 repositories) and limited to what the
  project does: Pegang `base, base-sepolia, tokenized-stocks, stock-tokens, mcp-server, ai-agents, solidity, viem`;
  Sampul `base, base-sepolia, tokenized-stocks, stock-tokens, solidity, viem`; Sharefeed `base, base-sepolia,
  tokenized-stocks, oracle, price-feed, twap, solidity`. Sharefeed's description now uses its README one-liner.
- Visibility is not changed here; only the gate that owns it may open a repository.
- The Sampul form copy reads visibility when it is generated: PUBLIC puts `https://github.com/aimanmalib/sampul` in
  the repo field, anything else (PRIVATE, or the lookup failing) keeps the Sourcify link.
- The copy replaces the body of the top-three block whatever its order, and still refuses to write if the block or
  the repo section is missing.

## Rollback

Topics and description: set them again with `gh`. The copy script keeps its previous version beside it on the host.
