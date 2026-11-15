import { defineConfig } from "vitest/config";

// Default suite is offline (recorded fixtures). A separate "live" suite will read real RPC and is never part of the gate.
export default defineConfig({
  test: { include: ["test/**/*.test.ts"], exclude: ["test/live/**"], environment: "node" },
});
