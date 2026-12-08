import { defineConfig } from "vitest/config";

// Relay tests against real mirror contracts on a local anvil chain. Run through scripts/anvil-local.sh with PEGANG_MIRROR=1
// (it sets PEGANG_ANVIL_RPC and PEGANG_ANVIL_JSON); the gate runs them after forge build. Never part of the offline suite.
export default defineConfig({
  test: { include: ["test-anvil/**/*.test.ts"], environment: "node", testTimeout: 60_000, fileParallelism: false },
});
