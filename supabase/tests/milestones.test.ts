import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { draft, MODES, publishVolume, SEEDED_REPORT, TestDb, TX, USERS, verify, type Who } from "./harness";

describe.each(MODES)("milestones ($mode)", ({ autoExpose }) => {
  let db: TestDb;
  beforeAll(async () => { db = await TestDb.create(autoExpose); });
  afterAll(() => db.close());
  beforeEach(() => db.begin());
  afterEach(() => db.rollback());

  const TODAY = "(now() at time zone 'Africa/Lagos')::date";
  const agree = async ({ who = "prudent" as Who, tx = TX.alpha, volume = null as number | null, repaid = null as number | null } = {}) =>
    (await db.as<{ id: string }>(who, `insert into public.milestones (transaction_id, title, due_date, target_volume, target_repaid)
      values ($1, 'Goods inspected', '2027-01-31', $2, $3) returning id`, [tx, volume, repaid]))[0].id;
  const complete = (id: string, { who = "prudent" as Who, report = SEEDED_REPORT as string | null, on = TODAY } = {}) =>
    db.affected(who, `update public.milestones set status = 'completed', completed_on = ${on}, report_id = $2 where id = $1`, [id, report]);
  const move = (id: string, status: string, who: Who = "prudent") =>
    db.affected(who, "update public.milestones set status = $2, completed_on = null, report_id = null where id = $1", [id, status]);
  const stored = async (id: string) => (await db.as("postgres", "select * from public.milestones where id = $1", [id]))[0];

  it("are read by both parties to the transaction and nobody else", async () => {
    const seen = async (who: Who) => (await db.as<{ n: number }>(who, "select count(*)::int n from public.milestones where transaction_id = $1", [TX.alpha]))[0].n;
    expect([await seen("prudent"), await seen("investorA"), await seen("alpha")]).toEqual([5, 5, 5]);
    expect([await seen("investorB"), await seen("noProfile")]).toEqual([0, 0]);
  });
  it("are agreed, completed and withdrawn by Prudent only", async () => {
    const id = await agree();
    for (const who of ["investorA", "alpha"] as const) {
      await expect(agree({ who }), who).rejects.toThrow(/row-level security/);
      expect(await complete(id, { who }), who).toBe(0);
      expect(await move(id, "withdrawn", who), who).toBe(0);
    }
    for (const who of ["anon", "service_role"] as const) await expect(agree({ who }), who).rejects.toThrow(/permission denied/);
    expect(await stored(id)).toMatchObject({ status: "pending", created_by: USERS.prudent, status_by: null });
  });

  it("are completed only by a published report on the same transaction, for every role", async () => {
    const id = await agree();
    const unpublished = await draft(db, 90);
    const elsewhere = await publishVolume(db, 10, TX.meridian);
    for (const who of ["prudent", "postgres"] as const) {
      await expect(complete(id, { who, report: unpublished }), who).rejects.toThrow(/completed by a published report/);
      await expect(complete(id, { who, report: elsewhere }), who).rejects.toThrow(/completed by a published report/);
      await expect(complete(id, { who, report: null }), who).rejects.toThrow(/completed by a published report/);
    }
    await verify(db, unpublished);
    await expect(complete(id, { report: unpublished })).rejects.toThrow(/completed by a published report/);
    expect(await complete(id)).toBe(1);
    expect(await stored(id)).toMatchObject({ status: "completed", report_id: SEEDED_REPORT, status_by: USERS.prudent });
  });
  it("are never completed in the future, or without a date", async () => {
    const id = await agree();
    await expect(complete(id, { on: `${TODAY} + 1` })).rejects.toThrow(/in the future/);
    await expect(complete(id, { on: "null" })).rejects.toThrow(/milestone_completion_is_confirmed/);
  });
  it("with a target can't be ticked off by hand, because the figures decide", async () => {
    for (const id of [await agree({ volume: 90 }), await agree({ repaid: 50_000_000 })]) {
      await expect(complete(id)).rejects.toThrow(/milestone_completion_is_confirmed/);
      expect(await move(id, "withdrawn")).toBe(1);
    }
    await expect(agree({ volume: 90, repaid: 5 })).rejects.toThrow(/milestone_has_one_target/);
  });
  it("can't ask for nothing, NaN, or more than the capital", async () => {
    for (const target of [0, -1]) await expect(agree({ volume: target })).rejects.toThrow(/target_volume/);
    await expect(agree({ volume: NaN })).rejects.toThrow(/target_volume/);
    await expect(agree({ repaid: 100_000_000.01 })).rejects.toThrow(/more than the capital deployed/);
    await agree({ repaid: 100_000_000 });
  });

  it("keep what was agreed: no rewording, no new date, no deletion", async () => {
    const id = await agree();
    for (const change of ["title = 'x'", "due_date = '2030-01-01'", "target_volume = 5", `transaction_id = '${TX.meridian}'`]) {
      await expect(db.as("prudent", `update public.milestones set ${change} where id = $1`, [id]), change).rejects.toThrow(/permission denied/);
      await expect(db.as("postgres", `update public.milestones set ${change} where id = $1`, [id]), change).rejects.toThrow(/cannot be changed/);
    }
    await expect(db.as("prudent", "delete from public.milestones where id = $1", [id])).rejects.toThrow(/permission denied/);
    await expect(db.as("postgres", "delete from public.milestones where id = $1", [id])).rejects.toThrow(/cannot be deleted/);
    await expect(db.as("postgres", "truncate public.milestones")).rejects.toThrow(/append-only/);
  });
  it("move only along the allowed path, and each step is audited", async () => {
    const id = await agree();
    await complete(id);
    await expect(complete(id, { on: `${TODAY} - 1` })).rejects.toThrow(/reopen it first/);
    await expect(move(id, "withdrawn")).rejects.toThrow(/invalid milestone status change/);
    await move(id, "pending");
    await move(id, "withdrawn");
    await expect(move(id, "pending")).rejects.toThrow(/invalid milestone status change/);
    await expect(db.as("postgres", "insert into public.milestones (transaction_id, title, due_date, status, completed_on, report_id) values ($1, 'x', '2027-01-01', 'completed', '2026-12-01', $2)", [TX.alpha, SEEDED_REPORT]))
      .rejects.toThrow(/created as pending/);
    expect(await db.as("prudent", "select action, actor_id from public.audit_log where entity_id = $1 order by created_at", [id]))
      .toEqual(["created", "completed", "pending", "withdrawn"].map((step) => ({ action: `milestones.${step}`, actor_id: USERS.prudent })));
  });
});
