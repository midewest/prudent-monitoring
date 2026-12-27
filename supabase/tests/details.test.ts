import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { draft, MODES, ORGS, publish, repay, reverse, TestDb, TX, USERS, verify, type Who } from "./harness";

describe.each(MODES)("transaction details and investee profiles ($mode)", ({ autoExpose }) => {
  let db: TestDb;
  beforeAll(async () => { db = await TestDb.create(autoExpose); });
  afterAll(() => db.close());
  beforeEach(() => db.begin());
  afterEach(() => db.rollback());

  const HORIZON = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  type Details = { investee: string; investor: string; commodity: string; capital: number; unit: string; activity: string | null; starts: string | null; ends: string | null };
  /** Horizon's, as they would be on Prudent's screen. */
  const onScreen = async (tx = TX.horizon) => (await db.as<Details>("postgres", `select investee_org_id investee, investor_org_id investor, commodity,
    capital_deployed::float8 capital, unit, commercial_activity activity, starts_on::text starts, ends_on::text ends from public.transactions where id = $1`, [tx]))[0];
  const change = async (changes: Partial<Details>, { who = "prudent" as Who, tx = TX.horizon, seen = undefined as Details | undefined } = {}) => {
    const now = seen ?? await onScreen(tx), next = { ...now, ...changes };
    await db.as(who, "select public.update_transaction_details($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
      [tx, next.investee, next.investor, next.commodity, next.capital, next.unit, next.activity, next.starts, next.ends, JSON.stringify(now)]);
  };
  const corrections: Partial<Details>[] = [{ investor: ORGS.investorB }, { investee: ORGS.alpha }, { commodity: "Maize" }, { capital: 60_000_000 }, { unit: "kg" }];

  it("can all be corrected while nothing rests on them, and each change is audited", async () => {
    for (const correction of corrections) await change(correction);
    await change({ activity: "Buy maize", starts: "2026-12-01", ends: "2027-05-31" });
    expect(await onScreen()).toEqual({ investee: ORGS.alpha, investor: ORGS.investorB, commodity: "Maize", capital: 60_000_000, unit: "kg", activity: "Buy maize", starts: "2026-12-01", ends: "2027-05-31" });
    const log = await db.as("prudent", "select actor_id from public.audit_log where entity_id = $1 and action = 'transactions.updated' and actor_id is not null", [TX.horizon]);
    expect(log).toEqual(Array(6).fill({ actor_id: USERS.prudent }));
  });
  it("are fixed by a repayment, even one that was reversed", async () => {
    await reverse(db, await repay(db, 1, { tx: TX.horizon }));
    for (const correction of corrections) await expect(change(correction), JSON.stringify(correction)).rejects.toThrow(/are fixed once/);
  });
  it("are fixed by a published report but not by a draft, and the activity and dates can still move", async () => {
    const id = await draft(db, 5, TX.horizon);
    await change({ commodity: "Cassava" });
    await verify(db, id);
    await change({ commodity: "Millet" });
    await publish(db, id);
    for (const correction of corrections) await expect(change(correction), JSON.stringify(correction)).rejects.toThrow(/are fixed once/);
    await change({ activity: "Sell to a second plant", ends: "2027-09-30" });
    expect(await onScreen()).toMatchObject({ activity: "Sell to a second plant", ends: "2027-09-30" });
  });
  it("are never saved over a change made since they were opened", async () => {
    const seen = await onScreen();
    await change({ activity: "Changed by a colleague" });
    await expect(change({ capital: 1 }, { seen })).rejects.toThrow(/changed after it was opened/);
    expect(await onScreen()).toMatchObject({ capital: 50_000_000, activity: "Changed by a colleague" });
  });
  it("can't be changed by an investee or investor, so neither can end the other's access", async () => {
    for (const who of ["alpha", "investorA", "noProfile"] as const) {
      await expect(change({ investor: ORGS.investorB }, { who, tx: TX.alpha }), who).rejects.toThrow(/only prudent/);
      for (const column of ["investor_org_id = gen_random_uuid()", "commercial_activity = 'x'", "capital_deployed = 1", "starts_on = now()"]) {
        await expect(db.as(who, `update public.transactions set ${column}`), `${who}: ${column}`).rejects.toThrow(/permission denied/);
      }
    }
    for (const who of ["anon", "service_role"] as const) await expect(change({}, { who }), who).rejects.toThrow(/permission denied/);
  });
  it("must still make sense", async () => {
    await expect(change({ ends: "2026-01-01" })).rejects.toThrow(/tx_ends_after_it_starts/);
    for (const capital of [0, -5, NaN, 1.005]) await expect(change({ capital }), String(capital)).rejects.toThrow(/greater than zero|is_a_number/);
    await expect(change({ investor: ORGS.alpha })).rejects.toThrow(/tx_investor_is_investor/);
    await expect(change({ capital: 40_000_000 })).rejects.toThrow(/repayment milestone is more than this capital/);
  });

  it("profiles are written by Prudent and belong to investees only", async () => {
    const [{ id }] = await db.as<{ id: string }>("prudent", "insert into public.organizations (name, type, sector, contact_email) values ('Delta Grains', 'investee', 'Grain', 'x@delta.example') returning id");
    await db.as("prudent", "update public.organizations set location = 'Jos' where id = $1", [id]);
    await expect(db.as("prudent", `update public.organizations set sector = 'Finance' where id = '${ORGS.investorA}'`)).rejects.toThrow(/only_investees_have_a_profile/);
    for (const who of ["investorA", "alpha"] as const) expect(await db.affected(who, "update public.organizations set location = 'x'"), who).toBe(0);
  });
  it("an investee sees who has access to its records, by name, and no other investor or investee", async () => {
    const seen = () => db.as("alpha", "select name, sector, contact_email from public.organizations where type = 'investor'");
    expect(await seen()).toEqual([{ name: "Investor A", sector: null, contact_email: null }]);
    expect(await db.as("alpha", "select 1 from public.organizations where id = $1", [HORIZON])).toEqual([]);
    await change({ investor: ORGS.investorB, investee: ORGS.alpha });
    expect((await seen()).map((o) => o.name).sort()).toEqual(["Investor A", "Investor B"]);
  });
});
