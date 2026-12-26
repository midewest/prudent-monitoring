import { defineConfig } from "vitest/config";

// Needs Docker, so it is kept out of `npm test`.
export default defineConfig({ test: { include: ["supabase/tests/*.race.ts"], testTimeout: 30_000, hookTimeout: 120_000 } });
