import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MODES, SEEDED_REPORT, TX, TestDb, USERS, draft, publish, verify, type Who } from "./harness";

describe.each(MODES)("recommendations ($mode)", ({ autoExpose }) => {
  let db: TestDb;
  beforeAll(async () => { db = await TestDb.create(autoExpose); });
  afterAll(() => db.close());
  beforeEach(() => db.begin());
  afterEach(() => db.rollback());

  const add = async (report: string | null = SEEDED_REPORT, { who = "prudent" as Who, tx = TX.alpha, text = "Procure the remaining 20 MT." } = {}) =>
    (await db.as<{ id: string }>(who, "insert into public.recommendations (transaction_id, report_id, text) values ($1, $2, $3) returning id", [tx, report, text]))[0].id;
  const move = (id: string, status: string, who: Who = "prudent") =>
    db.affected(who, "update public.recommendations set status = $2 where id = $1", [id, status]);
  const seen = (who: Who) => db.as(who, "select status, text from public.recommendations");

  it("reaches only the investor and investee on its own transaction", async () => {
    await add();
    for (const who of ["prudent", "investorA", "alpha"] as const) expect(await seen(who), who).toEqual([{ status: "open", text: "Procure the remaining 20 MT." }]);
    for (const who of ["investorB", "noProfile"] as const) expect(await seen(who), who).toEqual([]);
  });
  it("can only follow from a published report, so it cannot reveal a draft's findings", async () => {
    const id = await draft(db, 40);
    await expect(add(id)).rejects.toThrow(/must follow from a published report/);
    await verify(db, id);
    await expect(add(id)).rejects.toThrow(/must follow from a published report/);
    expect(await seen("investorA")).toEqual([]);
    await publish(db, id);
    await add(id);
    expect(await seen("investorA")).toHaveLength(1);
  });
  it("must belong to the same transaction as its report, and say something", async () => {
    await expect(add(SEEDED_REPORT, { tx: TX.meridian })).rejects.toThrow(/rec_report_on_same_tx/);
    await expect(add(null)).rejects.toThrow(/published report|null value/);
    await expect(add(SEEDED_REPORT, { text: " \n " })).rejects.toThrow(/rec_has_text/);
  });
  it("moves through its statuses one step at a time, recording who moved it", async () => {
    const id = await add();
    await expect(move(id, "done")).rejects.toThrow(/invalid recommendation status change: open to done/);
    for (const step of ["in_progress", "done", "in_progress", "withdrawn"]) expect(await move(id, step), step).toBe(1);
    for (const step of ["open", "in_progress", "done"]) await expect(move(id, step), step).rejects.toThrow(/invalid recommendation status change/);
    expect((await db.as("investorA", "select status, status_by from public.recommendations"))[0]).toEqual({ status: "withdrawn", status_by: USERS.prudent });
    expect((await db.as("prudent", "select action, actor_id from public.audit_log where entity_id = $1 order by created_at", [id])))
      .toEqual(["created", "in_progress", "done", "in_progress", "withdrawn"].map((step) => ({ action: `recommendations.${step}`, actor_id: USERS.prudent })));
  });
  it("cannot be reworded, moved, signed for someone else or deleted once shared", async () => {
    const id = await add();
    for (const sql of [
      "update public.recommendations set text = 'x'", "update public.recommendations set report_id = null",
      `update public.recommendations set status_by = '${USERS.investorA}'`, "delete from public.recommendations",
      `insert into public.recommendations (transaction_id, report_id, text, status) values ('${TX.alpha}', '${SEEDED_REPORT}', 'x', 'done')`,
    ]) await expect(db.as("prudent", sql), sql).rejects.toThrow(/permission denied/);
    await expect(db.as("postgres", "update public.recommendations set text = 'x' where id = $1", [id])).rejects.toThrow(/cannot be reworded/);
    await expect(db.as("postgres", "delete from public.recommendations")).rejects.toThrow(/withdraw it instead/);
  });
  it("cannot be written by anyone but Prudent", async () => {
    const id = await add();
    for (const who of ["investorA", "alpha", "investorB", "noProfile"] as const) {
      await expect(add(SEEDED_REPORT, { who }), who).rejects.toThrow(/row-level security/);
      expect(await move(id, "in_progress", who), who).toBe(0);
    }
  });
});
