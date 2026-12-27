import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { investorExposure } from "../../src/lib/calculations";
import { MODES, ORGS, SEEDED_REPORT, TX, TestDb, USERS, publishVolume, type Who } from "./harness";

const TABLES = [
  "organizations", "profiles", "transactions", "milestones", "monitoring_reports", "evidence_files",
  "repayments", "risk_alerts", "recommendations", "commodity_prices", "exchange_rates", "audit_log",
];

describe.each(MODES)("access control ($mode)", ({ autoExpose }) => {
  let db: TestDb;
  beforeAll(async () => { db = await TestDb.create(autoExpose); });
  afterAll(() => db.close());
  beforeEach(() => db.begin());
  afterEach(() => db.rollback());

  const names = async (who: Who, sql: string) =>
    (await db.as<{ name: string }>(who, sql)).map((r) => r.name);

  it("SQL files apply twice without duplicating seed data", async () => {
    const [counts] = await db.as("postgres", `select
      (select count(*)::int from public.organizations) orgs,
      (select count(*)::int from public.transactions) tx,
      (select count(*)::int from public.repayments) repayments,
      (select count(*)::int from public.monitoring_reports) reports,
      (select count(*)::int from public.risk_alerts) alerts,
      (select count(*)::int from public.milestones) milestones`);
    expect(counts).toEqual({ orgs: 5, tx: 3, repayments: 2, reports: 1, alerts: 1, milestones: 11 });
  });

  describe("table grants", () => {
    it("signed-in users can query every table", async () => {
      for (const t of TABLES) await db.as("prudent", `select * from public.${t}`);
    });
    it("anon can query none", async () => {
      for (const t of TABLES) {
        await expect(db.as("anon", `select * from public.${t}`), t).rejects.toThrow(/permission denied/);
      }
    });
    it("service role can seed profiles", async () => {
      await db.as("service_role", `insert into public.profiles (id, role) values ('${USERS.noProfile}', 'prudent')
        on conflict (id) do update set role = excluded.role`);
    });
    it("service role cannot write financial, monitoring or audit records", async () => {
      for (const sql of [
        `update public.transactions set capital_deployed = 1`,
        `insert into public.repayments (transaction_id, amount, idempotency_key) values ('${TX.alpha}', 1, gen_random_uuid())`,
        `insert into public.monitoring_reports (transaction_id) values ('${TX.alpha}')`,
        `insert into public.risk_alerts (transaction_id, title, detail) values ('${TX.alpha}', 'x', 'x')`,
        `insert into public.audit_log (actor_role, action, entity_type) values ('x', 'x', 'x')`,
      ]) await expect(db.as("service_role", sql), sql).rejects.toThrow(/permission denied/);
    });
    it("anon cannot run any function, and internal functions are unreachable", async () => {
      for (const call of [
        "auth_role()", "auth_org()", `can_see_tx('${TX.alpha}')`, `can_see_org('${ORGS.alpha}')`,
        `verify_report('${SEEDED_REPORT}', now())`, `reopen_report('${SEEDED_REPORT}')`, `publish_report('${SEEDED_REPORT}', now())`,
        `record_repayment('${TX.alpha}', 1, 'NGN', gen_random_uuid(), 1)`, `reverse_repayment('${TX.alpha}', 'x', gen_random_uuid())`, "outstanding_principal(null)",
        `record_evidence_access('${TX.alpha}')`, "orphaned_evidence()", "record_evidence_cleanup(array['x'])",
        `record_price_update('${USERS.prudent}', 'x', 'x', now(), '[]')`, `review_price('${USERS.prudent}', '${TX.alpha}', null, 'accepted', 'x')`,
        `set_price_withdrawn('${USERS.prudent}', '${TX.alpha}', true, 'x')`, `record_exchange_rates('${USERS.prudent}', 'x', 'x', '[]')`,
        `update_transaction_details('${TX.alpha}', '${ORGS.alpha}', '${ORGS.investorA}', 'x', 1, 'MT', null, null, null, '{}')`,
      ]) await expect(db.as("anon", `select public.${call}`), call).rejects.toThrow(/permission denied/);
      await expect(db.as("prudent", "select private.require_prudent()")).rejects.toThrow(/permission denied/);
      await expect(db.as("prudent", `select private.lock_report('${SEEDED_REPORT}', 'published', now(), 'x')`)).rejects.toThrow(/permission denied/);
    });
  });

  describe("tenant isolation", () => {
    it("each role sees only its own transactions", async () => {
      const sql = "select commodity as name from public.transactions order by 1";
      expect(await names("prudent", sql)).toEqual(["Lithium", "Sesame", "Soybeans"]);
      expect(await names("investorA", sql)).toEqual(["Sesame", "Soybeans"]);
      expect(await names("investorB", sql)).toEqual(["Lithium"]);
      expect(await names("alpha", sql)).toEqual(["Sesame"]);
      expect(await names("noProfile", sql)).toEqual([]);
    });
    it("Investor B gets nothing for Investor A's transaction, even by id", async () => {
      expect(await db.as("investorA", `select * from public.transactions where id = '${TX.alpha}'`)).toHaveLength(1);
      expect(await db.as("investorB", `select * from public.transactions where id = '${TX.alpha}'`)).toEqual([]);
      await db.as("prudent", `insert into public.recommendations (transaction_id, report_id, text) values ('${TX.alpha}', '${SEEDED_REPORT}', 'x')`);
      for (const t of ["monitoring_reports", "repayments", "risk_alerts", "recommendations"]) {
        const sql = `select * from public.${t} where transaction_id = '${TX.alpha}'`;
        expect((await db.as("investorA", sql)).length, t).toBeGreaterThan(0);
        expect(await db.as("investorB", sql), t).toEqual([]);
      }
    });
    it("seeded exposure is 130m for Investor A and 50m for Investor B", async () => {
      const exposure = async (who: Who) => {
        const tx = await db.as<{ id: string; capital_deployed: string }>(who, "select id, capital_deployed from public.transactions");
        const rep = await db.as<{ transaction_id: string; amount: string }>(who, "select transaction_id, amount from public.repayments");
        return investorExposure(tx.map((t) => ({
          capitalDeployed: Number(t.capital_deployed),
          repayments: rep.filter((r) => r.transaction_id === t.id).map((r) => ({ amount: Number(r.amount) })),
        })));
      };
      expect(await exposure("investorA")).toBe(130_000_000);
      expect(await exposure("investorB")).toBe(50_000_000);
    });
    it("investors and investees cannot write anything", async () => {
      for (const who of ["investorA", "alpha"] as const) {
        for (const sql of [
          `insert into public.organizations (name, type) values ('x', 'investor')`,
          `insert into public.transactions (investee_org_id, investor_org_id, commodity, capital_deployed) values ('${ORGS.alpha}', '${ORGS.investorA}', 'x', 1)`,
          `insert into public.monitoring_reports (transaction_id) values ('${TX.alpha}')`,
          `insert into public.milestones (transaction_id, title, due_date) values ('${TX.alpha}', 'x', now())`,
          `insert into public.recommendations (transaction_id, report_id, text) values ('${TX.alpha}', '${SEEDED_REPORT}', 'x')`,
          "update public.risk_alerts set status = 'mitigated'",
          `insert into public.commodity_prices (commodity, price, currency, unit, source, observed_at) values ('x', 1, 'USD', 'MT', 'x', now())`,
          `update public.profiles set role = 'prudent'`,
        ]) await expect(db.as(who, sql), `${who}: ${sql}`).rejects.toThrow(/row-level security|permission denied/);
        expect(await db.affected(who, "update public.transactions set deviation_threshold_pct = 99")).toBe(0);
        expect(await db.affected(who, "update public.recommendations set status = 'done'")).toBe(0);
      }
      await expect(db.as("alpha", `update public.transactions set investor_org_id = '${ORGS.investorB}'`))
        .rejects.toThrow(/permission denied/);
    });
  });

  describe("organisation names", () => {
    const orgs = "select name from public.organizations order by 1";
    it("investors see their own investees' names on their transactions", async () => {
      expect(await db.as("investorA", `select t.commodity, o.name from public.transactions t
        left join public.organizations o on o.id = t.investee_org_id order by 1`)).toEqual([
        { commodity: "Sesame", name: "Alpha Commodities" },
        { commodity: "Soybeans", name: "Horizon Trading" },
      ]);
    });
    it("no one sees an unrelated organisation", async () => {
      expect(await names("investorA", orgs)).toEqual(["Alpha Commodities", "Horizon Trading", "Investor A"]);
      expect(await names("investorB", orgs)).toEqual(["Investor B", "Meridian Minerals"]);
      expect(await names("alpha", orgs)).toEqual(["Alpha Commodities", "Investor A"]);
      expect(await names("noProfile", orgs)).toEqual([]);
      expect(await names("prudent", orgs)).toHaveLength(5);
    });
  });

  describe("who can be an investor or investee", () => {
    const assign = (who: Who, investee: string, investor: string) =>
      db.as(who, `insert into public.transactions (investee_org_id, investor_org_id, commodity, capital_deployed) values ('${investee}', '${investor}', 'x', 1)`);

    it("is decided by the organisation's type, for every role including the database owner", async () => {
      for (const who of ["prudent", "postgres"] as const) {
        await expect(assign(who, ORGS.alpha, ORGS.alpha), who).rejects.toThrow(/tx_investor_is_investor/);
        await expect(assign(who, ORGS.investorB, ORGS.investorA), who).rejects.toThrow(/tx_investee_is_investee/);
        await expect(assign(who, ORGS.investorA, ORGS.alpha), who).rejects.toThrow(/tx_invest(or|ee)_is_/);
        await assign(who, ORGS.alpha, ORGS.investorB);
      }
      await expect(db.as("postgres", `update public.transactions set investor_org_id = '${ORGS.alpha}'`)).rejects.toThrow(/tx_investor_is_investor/);
    });
    it("cannot be got round by writing the type column or changing the organisation", async () => {
      await expect(db.as("prudent", `insert into public.transactions (investee_org_id, investor_org_id, investor_type, commodity, capital_deployed)
        values ('${ORGS.alpha}', '${ORGS.alpha}', 'investee', 'x', 1)`)).rejects.toThrow(/permission denied|investor_type/);
      await expect(db.as("postgres", `insert into public.transactions (investee_org_id, investor_org_id, investor_type, commodity, capital_deployed)
        values ('${ORGS.alpha}', '${ORGS.alpha}', 'investee', 'x', 1)`)).rejects.toThrow(/investor_type/);
      await expect(db.as("prudent", `update public.organizations set type = 'investee' where id = '${ORGS.investorA}'`)).rejects.toThrow(/permission denied/);
      await expect(db.as("postgres", `update public.organizations set type = 'investee' where id = '${ORGS.investorA}'`)).rejects.toThrow(/tx_investor_is_investor/);
    });
  });

  it("a new Prudent transaction is credited to the signed-in user, who cannot credit someone else", async () => {
    const cols = "investee_org_id, investor_org_id, commodity, capital_deployed";
    const vals = `'${ORGS.alpha}', '${ORGS.investorB}', 'Cocoa', 5`;
    const [row] = await db.as("prudent", `insert into public.transactions (${cols}) values (${vals}) returning created_by`);
    expect(row.created_by).toBe(USERS.prudent);
    await expect(db.as("prudent", `insert into public.transactions (${cols}, created_by) values (${vals}, '${USERS.investorA}')`))
      .rejects.toThrow(/permission denied/);
  });

  it("published reports reach only the parties to the transaction", async () => {
    const id = await publishVolume(db, 50, TX.meridian);
    const sql = `select id from public.monitoring_reports where id = '${id}'`;
    expect(await db.as("investorB", sql)).toHaveLength(1);
    expect(await db.as("investorA", sql)).toEqual([]);
    expect(await db.as("alpha", sql)).toEqual([]);
  });
});
