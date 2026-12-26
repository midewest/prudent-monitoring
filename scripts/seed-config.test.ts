import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadEnvFileIfPresent, readSeedConfig } from "./seed-config";

const valid = {
  NEXT_PUBLIC_SUPABASE_URL: "http://localhost:1",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
  SEED_PASSWORD: "a-long-test-password",
};

describe("readSeedConfig", () => {
  it("has no fallback password", () => {
    expect(() => readSeedConfig({ ...valid, SEED_PASSWORD: undefined })).toThrow(/SEED_PASSWORD/);
    expect(() => readSeedConfig({ ...valid, SEED_PASSWORD: "" })).toThrow(/SEED_PASSWORD/);
  });
  it("rejects a short password without echoing it", () => {
    expect(() => readSeedConfig({ ...valid, SEED_PASSWORD: "hunter2" })).toThrow(/at least 12/);
    expect(() => readSeedConfig({ ...valid, SEED_PASSWORD: "hunter2" })).not.toThrow(/hunter2/);
  });
  it("names every missing variable", () => {
    expect(() => readSeedConfig({})).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SEED_PASSWORD/,
    );
  });
  it("returns the configured values", () => {
    expect(readSeedConfig(valid).password).toBe(valid.SEED_PASSWORD);
  });
});

describe("loadEnvFileIfPresent", () => {
  const dir = mkdtempSync(join(tmpdir(), "seed-env-"));
  afterEach(() => {
    delete process.env.SEED_TEST_NEW;
    delete process.env.SEED_TEST_SET;
    rmSync(dir, { recursive: true, force: true });
  });
  it("loads the file, keeps existing variables, and tolerates a missing file", () => {
    const file = join(dir, "test.env");
    writeFileSync(file, "SEED_TEST_NEW=from-file\nSEED_TEST_SET=from-file\n");
    process.env.SEED_TEST_SET = "from-shell";
    loadEnvFileIfPresent(file);
    expect(process.env.SEED_TEST_NEW).toBe("from-file");
    expect(process.env.SEED_TEST_SET).toBe("from-shell");
    expect(() => loadEnvFileIfPresent(join(dir, "absent.env"))).not.toThrow();
  });
});

describe(".gitignore", () => {
  // --no-index: judge by the rules alone, whether or not the file is already tracked.
  const ignored = (path: string) =>
    spawnSync("git", ["check-ignore", "--no-index", "-q", path]).status === 0;
  it("ships the env template and nothing with real values", () => {
    expect(ignored(".env.local.example")).toBe(false);
    for (const f of [".env", ".env.local", ".env.production", ".env.production.local"]) {
      expect(ignored(f), f).toBe(true);
    }
  });
});
