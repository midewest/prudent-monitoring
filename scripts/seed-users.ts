/**
 * Seed test auth users + matching profiles via the Supabase Admin API.
 * Safe to re-run: existing users are reused and their password is reset to SEED_PASSWORD.
 *
 *   npm run seed:users
 *
 * Reads .env.local: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SEED_PASSWORD.
 * There is no default password: these logins include the Prudent admin on the live site.
 * Run schema.sql + seed.sql first (orgs must exist).
 */
import { createClient } from "@supabase/supabase-js";
import { loadEnvFileIfPresent, readSeedConfig } from "./seed-config";

const ORG = {
  investorA: "11111111-1111-1111-1111-111111111111",
  investorB: "22222222-2222-2222-2222-222222222222",
  alpha: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
};

const USERS = [
  { email: "prudent@demo.test",   role: "prudent",  org_id: null as string | null, full_name: "Prudent Admin" },
  { email: "investora@demo.test", role: "investor", org_id: ORG.investorA,          full_name: "Investor A" },
  { email: "investorb@demo.test", role: "investor", org_id: ORG.investorB,          full_name: "Investor B" },
  { email: "alpha@demo.test",     role: "investee", org_id: ORG.alpha,              full_name: "Alpha Commodities" },
];

async function main() {
  loadEnvFileIfPresent(".env.local");
  const { url, serviceKey, password } = readSeedConfig(process.env);
  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  async function findUserByEmail(email: string) {
    let page = 1;
    for (;;) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw error;
      const hit = data.users.find((u) => u.email === email);
      if (hit) return hit;
      if (data.users.length < 1000) return null;
      page += 1;
    }
  }

  for (const u of USERS) {
    const existing = await findUserByEmail(u.email);
    const { data, error } = existing
      ? await admin.auth.admin.updateUserById(existing.id, { password })
      : await admin.auth.admin.createUser({ email: u.email, password, email_confirm: true });
    if (error) throw error;
    console.log(existing ? "updated" : "created", u.email);

    const { error: perr } = await admin
      .from("profiles")
      .upsert({ id: data.user.id, role: u.role, org_id: u.org_id, full_name: u.full_name });
    if (perr) throw perr;
  }
  console.log("Done. Password: the SEED_PASSWORD you set.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
