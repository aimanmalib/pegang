import { defineConfig } from "vitest/config";

// Root suite: repository-wide checks on config/ and language files (offline, no network).
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
