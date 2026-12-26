import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { environment: "node", include: ["e2e/**/*.e2e.test.ts"], testTimeout: 90_000, maxConcurrency: 6 },
});
