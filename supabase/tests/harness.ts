// Applies the project's SQL to an in-process Postgres with stand-ins for the parts Supabase provides.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const sqlFile = (name: string) => readFileSync(join(__dirname, "..", name), "utf8");

/** Supabase projects differ in what new tables grant by default. The schema must work under both. */
export const MODES = [
  { mode: "default grants on", autoExpose: true },
  { mode: "default grants off", autoExpose: false },
];

export const USERS = {
  prudent: "00000000-0000-4000-8000-0000000000f1",
  investorA: "00000000-0000-4000-8000-0000000000f2",
  investorB: "00000000-0000-4000-8000-0000000000f3",
  alpha: "00000000-0000-4000-8000-0000000000f4",
  noProfile: "00000000-0000-4000-8000-0000000000f5",
};
export const ORGS = {
  investorA: "11111111-1111-1111-1111-111111111111",
  investorB: "22222222-2222-2222-2222-222222222222",
  alpha: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
};
export const TX = {
  alpha: "a0000000-0000-0000-0000-000000000001",
  horizon: "a0000000-0000-0000-0000-000000000002",
  meridian: "a0000000-0000-0000-0000-000000000003",
};
export const SEEDED_REPORT = "e0000000-0000-0000-0000-000000000001";

/** A signed-in user, a bare API role, or "postgres" (the owner: what the SQL editor runs as). */
export type Who = keyof typeof USERS | "anon" | "service_role" | "postgres";
type Row = Record<string, unknown>;

const supabaseStandIn = (autoExpose: boolean) => `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;

  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;

  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean,
    file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(),
    bucket_id text references storage.buckets(id), name text, created_at timestamptz default now(), unique (bucket_id, name));
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;

  grant usage on schema public, auth, storage to anon, authenticated, service_role;
  grant all on all tables in schema storage to anon, authenticated, service_role;
  alter default privileges in schema public
    grant execute on functions to anon, authenticated, service_role;
  ${autoExpose ? "alter default privileges in schema public grant all on tables to anon, authenticated, service_role;" : ""}
`;

/** Everything a test database needs, in order. */
export const setUp = (autoExpose: boolean): string[] => [
  supabaseStandIn(autoExpose),
  // Twice, so every suite runs against a re-applied schema.
  ...[1, 2].flatMap(() => ["schema.sql", "storage-policies.sql", "seed.sql"].map(sqlFile)),
  `insert into auth.users values ${Object.values(USERS).map((id) => `('${id}')`)};
   insert into public.profiles (id, role, org_id) values
     ('${USERS.prudent}', 'prudent', null),
     ('${USERS.investorA}', 'investor', '${ORGS.investorA}'),
     ('${USERS.investorB}', 'investor', '${ORGS.investorB}'),
     ('${USERS.alpha}', 'investee', '${ORGS.alpha}');`,
];

export class TestDb {
  private constructor(private readonly pg: PGlite) {}

  static async create(autoExpose: boolean): Promise<TestDb> {
    const pg = new PGlite({ extensions: { pgcrypto } });
    for (const sql of setUp(autoExpose)) await pg.exec(sql);
    return new TestDb(pg);
  }

  /** Wrap each test: begin() before, rollback() after. */
  begin = () => this.pg.exec("begin");
  rollback = () => this.pg.exec("rollback");
  close = () => this.pg.close();

  /** Run one statement as `who`. A failure undoes only that statement, like a separate API request. */
  async as<T extends Row = Row>(who: Who, sql: string, params: unknown[] = []): Promise<T[]> {
    return (await this.run<T>(who, sql, params)).rows;
  }

  /** As `as`, but returns how many rows were changed. */
  async affected(who: Who, sql: string, params: unknown[] = []): Promise<number> {
    return (await this.run(who, sql, params)).affectedRows ?? 0;
  }

  private async run<T>(who: Who, sql: string, params: unknown[]) {
    const uid = who in USERS ? USERS[who as keyof typeof USERS] : null;
    const role = uid ? "authenticated" : who;
    const claims = who === "postgres" ? "" : JSON.stringify({ role, ...(uid && { sub: uid }) });
    const inTest = this.pg.isInTransaction();
    await this.pg.exec(inTest ? "savepoint stmt" : "begin");
    try {
      await this.pg.query("select set_config('request.jwt.claims', $1, true)", [claims]);
      if (who !== "postgres") await this.pg.exec(`set local role ${role}`);
      const result = await this.pg.query<T>(sql, params);
      await this.pg.exec("reset role");
      await this.pg.exec(inTest ? "release stmt" : "commit");
      return result;
    } catch (e) {
      await this.pg.exec(inTest ? "rollback to stmt" : "rollback");
      throw e;
    }
  }
}

/** Prudent drafts a report; returns its id. */
export async function draft(db: TestDb, volume: number | null, tx = TX.alpha): Promise<string> {
  const [row] = await db.as<{ id: string }>(
    "prudent",
    "insert into public.monitoring_reports (transaction_id, summary, reported_volume) values ($1, 'test', $2) returning id",
    [tx, volume],
  );
  return row.id;
}
/** Signs off the current version, as someone does who has just opened the report. */
const signOff = (step: string) => (db: TestDb, id: string, who: Who = "prudent") =>
  db.as(who, `select public.${step}($1, (select updated_at from public.monitoring_reports where id = $1))`, [id]);
export const verify = signOff("verify_report");
export const publish = signOff("publish_report");
/** Records a repayment as someone does whose screen shows the current balance. */
export async function repay(db: TestDb, amount: string | number | null, { who = "prudent" as Who, currency = "NGN", key = randomUUID() as string | null, tx = TX.alpha } = {}) {
  const [row] = await db.as<{ id: string }>(who, `select public.record_repayment($1, $2, $3, $4,
    (select public.outstanding_principal(t) from public.transactions t where t.id = $1)) as id`, [tx, amount, currency, key]);
  return row.id;
}
/** Takes a repayment back out, as someone does from its row on the transaction page. */
export async function reverse(db: TestDb, repayment: string, { who = "prudent" as Who, reason = "Entered twice" as string | null, key = randomUUID() as string | null } = {}) {
  const [row] = await db.as<{ id: string }>(who, "select public.reverse_repayment($1, $2, $3) as id", [repayment, reason, key]);
  return row.id;
}
export async function publishVolume(db: TestDb, volume: number | null, tx = TX.alpha) {
  const id = await draft(db, volume, tx);
  await verify(db, id);
  await publish(db, id);
  return id;
}
