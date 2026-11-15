import { defineConfig } from "vitest/config";

// Root suite: repository-wide checks on config/ and language files, plus web unit tests (offline, no network).
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts", "apps/web/test/**/*.test.ts"],
    environment: "node",
  },
});
