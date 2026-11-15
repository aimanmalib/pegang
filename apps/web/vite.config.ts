import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Static build served by apps/api. Language files are read from the shared config/ directory.
export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: ["../.."] } },
  build: { outDir: "dist", emptyOutDir: true },
});
