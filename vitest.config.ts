import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Next resolves this import itself; outside Next it needs somewhere to point.
      "server-only": "next/dist/compiled/server-only/empty.js",
    },
  },
  test: {
    environment: "node",
    include: ["{src,scripts,supabase}/**/*.test.ts"],
    // Database suites boot an in-process Postgres.
    hookTimeout: 60_000,
  },
});
