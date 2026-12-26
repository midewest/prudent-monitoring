const MIN_PASSWORD_LENGTH = 12;

/** Load an env file if it exists. Variables already set in the environment win. */
export function loadEnvFileIfPresent(path: string): void {
  try {
    process.loadEnvFile(path);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
}

/** Read and validate seed settings. Error messages name variables, never their values. */
export function readSeedConfig(env: Record<string, string | undefined>) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  const password = env.SEED_PASSWORD;

  const missing = Object.entries({
    NEXT_PUBLIC_SUPABASE_URL: url,
    SUPABASE_SERVICE_ROLE_KEY: serviceKey,
    SEED_PASSWORD: password,
  })
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (!url || !serviceKey || !password) {
    throw new Error(`Missing in .env.local: ${missing.join(", ")}`);
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`SEED_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  return { url, serviceKey, password };
}
