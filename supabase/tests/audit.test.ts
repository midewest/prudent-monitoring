import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MODES, SEEDED_REPORT, TX, TestDb, USERS, draft, publish, publishVolume, repay, reverse, verify, type Who } from "./harness";

describe.each(MODES)("audit log ($mode)", ({ autoExpose }) => {
  let db: TestDb;
  beforeAll(async () => { db = await TestDb.create(autoExpose); });
  afterAll(() => db.close());
  beforeEach(() => db.begin());
  afterEach(() => db.rollback());

  const count = async () => (await db.as<{ n: number }>("postgres", "select count(*)::int n from public.audit_log"))[0].n;
  const since = async (n: number) =>
    db.as<{ action: string; actor_id: string; actor_role: string; metadata: Record<string, unknown> }>(
      "prudent", "select action, actor_id, actor_role, metadata from public.audit_log order by created_at offset $1", [n]);

  /** A file on a draft, in Storage and on the record; returns the record's id. */
  async function addFile(report: string, name: string): Promise<string> {
    const path = `${report}/${name}`;
    await db.as("prudent", "insert into storage.objects (bucket_id, name) values ('evidence', $1)", [path]);
    const [row] = await db.as<{ id: string }>("prudent", "insert into public.evidence_files (report_id, storage_path, file_name) values ($1, $2, $3) returning id", [report, path, name]);
    return row.id;
  }

  it("records every effect of a publication, with old and new values, against the signed-in user", async () => {
    const id = await draft(db, 60);
    await verify(db, id);
    const n = await count();
    await publish(db, id);
    const rows = await since(n);
    expect(rows.map((r) => r.action).sort()).toEqual(["monitoring_reports.published", "risk_alerts.updated", "transactions.updated"]);
    expect(rows.every((r) => r.actor_id === USERS.prudent && r.actor_role === "authenticated")).toBe(true);
    expect(rows.find((r) => r.action === "transactions.updated")!.metadata).toMatchObject({ actual_volume: { from: 80, to: 60 } });
  });
  it("records direct writes the app did not log itself", async () => {
    const n = await count();
    const id = await draft(db, 90);
    await verify(db, id);
    await db.as("prudent", "select public.reopen_report($1)", [id]);
    await db.as("prudent", "delete from public.monitoring_reports where id = $1", [id]);
    await db.as("prudent", `update public.transactions set deviation_threshold_pct = 50 where id = '${TX.alpha}'`);
    await repay(db, 5);
    expect((await since(n)).map((r) => r.action)).toEqual([
      "monitoring_reports.created", "monitoring_reports.verified", "monitoring_reports.draft", "monitoring_reports.deleted",
      "transactions.updated", "risk_alerts.mitigated", "repayments.created",
    ]);
  });
  it("identifies service-role writes, which have no user", async () => {
    const n = await count();
    await db.as("service_role", `insert into public.profiles (id, role) values ('${USERS.noProfile}', 'prudent')`);
    expect(await since(n)).toMatchObject([{ action: "profiles.created", actor_id: null, actor_role: "service_role" }]);
  });
  it("logs nothing for rejected or no-op changes", async () => {
    const n = await count();
    await expect(repay(db, 999_000_000)).rejects.toThrow(/exceed/);
    await db.as("prudent", `update public.transactions set deviation_threshold_pct = 10 where id = '${TX.alpha}'`);
    expect(await count()).toBe(n);
  });

  it("cannot be forged, changed or cleared through the API by any role", async () => {
    await publishVolume(db, 60);
    for (const who of ["prudent", "investorA", "alpha", "service_role", "anon"] as const) {
      for (const sql of [
        `insert into public.audit_log (actor_id, actor_role, action, entity_type) values ('${USERS.prudent}', 'authenticated', 'x', 'x')`,
        "update public.audit_log set action = 'x'",
        "delete from public.audit_log",
        "truncate public.audit_log",
      ]) await expect(db.as(who, sql), `${who}: ${sql}`).rejects.toThrow(/permission denied/);
    }
  });
  it("rejects edits and deletion from the SQL editor too", async () => {
    for (const sql of ["update public.audit_log set action = 'x'", "delete from public.audit_log", "truncate public.audit_log"]) {
      await expect(db.as("postgres", sql), sql).rejects.toThrow(/append-only/);
    }
  });
  it("is readable by Prudent only, in both forms", async () => {
    expect((await since(0)).length).toBeGreaterThan(0);
    for (const who of ["investorA", "alpha", "noProfile"] as const) {
      for (const source of ["audit_log", "audit_trail"]) expect(await db.as(who, `select * from public.${source}`), `${who} ${source}`).toEqual([]);
    }
    for (const who of ["anon", "service_role"] as const) await expect(db.as(who, "select * from public.audit_trail"), who).rejects.toThrow(/permission denied/);
  });

  describe("the readable form", () => {
    const trail = (where = "true", ...params: unknown[]) => db.as<{ action: string; record_name: string | null; transaction_id: string | null; transaction_name: string | null; actor_name: string | null }>(
      "prudent", `select action, record_name, transaction_id, transaction_name, actor_name from public.audit_trail where ${where} order by created_at`, params);

    it("has every entry exactly once", async () => {
      await publishVolume(db, 60);
      await reverse(db, await repay(db, 5));
      const [{ log, trail: readable }] = await db.as("prudent", `select (select json_agg(id order by id) from public.audit_log) log, (select json_agg(id order by id) from public.audit_trail) trail`);
      expect(readable).toEqual(log);
    });
    it("ties everything done on a transaction to it, whatever kind of entry it is", async () => {
      await db.as("postgres", "update public.profiles set full_name = 'Prudent Admin' where id = $1", [USERS.prudent]);
      const n = await count();
      const report = await draft(db, 60);
      const file = await addFile(report, "Ticket.pdf");
      await db.as("prudent", "update public.monitoring_reports set summary = 'Second visit' where id = $1", [report]);
      await db.as("investorB", "select public.record_evidence_access($1)", [file]);
      await verify(db, report);
      await publish(db, report);
      await reverse(db, await repay(db, 5));
      const [{ id }] = await db.as<{ id: string }>("prudent", "insert into public.recommendations (transaction_id, report_id, text) values ($1, $2, 'Visit again') returning id", [TX.alpha, SEEDED_REPORT]);
      await db.as("prudent", "update public.recommendations set status = 'in_progress' where id = $1", [id]);
      const rows = (await trail()).slice(n);
      expect(rows.map((r) => [r.action, r.record_name])).toEqual([
        ["monitoring_reports.created", "Second visit"], ["evidence_files.created", "Ticket.pdf"], ["monitoring_reports.updated", "Second visit"],
        ["evidence_files.refused", "Ticket.pdf"], ["monitoring_reports.verified", "Second visit"], ["monitoring_reports.published", "Second visit"],
        ["transactions.updated", null], ["risk_alerts.updated", "Procurement shortfall"], ["repayments.created", null], ["repayments.reversed", null],
        ["recommendations.created", "Visit again"], ["recommendations.in_progress", "Visit again"],
      ]);
      expect(new Set(rows.map((r) => `${r.transaction_id} ${r.transaction_name}`))).toEqual(new Set([`${TX.alpha} Alpha Commodities, Sesame`]));
      expect(rows.filter((r) => r.actor_name !== "Prudent Admin").map((r) => r.action)).toEqual(["evidence_files.refused"]);
      expect(await trail("transaction_id = $1", TX.meridian)).not.toContainEqual(expect.objectContaining({ transaction_name: "Alpha Commodities, Sesame" }));
    });
    it("still names a draft, and its evidence, after it is deleted", async () => {
      const report = await draft(db, 60);
      await addFile(report, "Ticket.pdf");
      await db.as("prudent", "delete from public.monitoring_reports where id = $1", [report]);
      expect(await trail("action like '%.deleted'")).toEqual(expect.arrayContaining([
        expect.objectContaining({ action: "monitoring_reports.deleted", record_name: "test", transaction_id: TX.alpha }),
        expect.objectContaining({ action: "evidence_files.deleted", record_name: "Ticket.pdf", transaction_id: TX.alpha }),
      ]));
    });
  });

  describe("opening evidence", () => {
    /** The answer, and the last thing recorded about the file. */
    const access = async (who: Who, id: string) => {
      const [{ allowed }] = await db.as<{ allowed: boolean }>(who, "select public.record_evidence_access($1) allowed", [id]);
      const [last] = await db.as<{ action: string; actor_id: string }>("prudent", "select action, actor_id from public.audit_log where entity_id = $1 order by created_at desc limit 1", [id]);
      return [allowed, last?.action, last?.actor_id];
    };
    /** What row-level security says about the same question. */
    const visible = async (who: Who, id: string) => (await db.as(who, "select 1 from public.evidence_files where id = $1", [id])).length === 1;

    it("gives the same answer as row-level security at every stage, and records it against the caller", async () => {
      const report = await draft(db, 60);
      const id = await addFile(report, "a.pdf");
      for (const step of [null, verify, publish]) {
        await step?.(db, report);
        for (const who of ["prudent", "investorA", "alpha", "investorB"] as const) {
          const allowed = await visible(who, id);
          expect(allowed, who).toBe(who === "prudent" || (step === publish && who !== "investorB"));
          expect(await access(who, id), who).toEqual([allowed, `evidence_files.${allowed ? "opened" : "refused"}`, USERS[who]]);
        }
      }
    });
    it("records nothing for a file that doesn't exist or an account that isn't set up", async () => {
      const n = await count();
      expect(await db.as("investorA", "select public.record_evidence_access($1) allowed", [TX.alpha])).toEqual([{ allowed: false }]);
      expect(await db.as("noProfile", "select public.record_evidence_access($1) allowed", [TX.alpha])).toEqual([{ allowed: false }]);
      expect(await count()).toBe(n);
    });
  });

  describe("the history of an alert", () => {
    const history = () => db.as<{ action: string; metadata: Record<string, { to: unknown }> }>("prudent", "select action, metadata from public.audit_log where entity_type = 'risk_alerts' order by created_at");

    it("keeps when and why it was raised, changed and closed, with the figures each time", async () => {
      const n = (await history()).length;
      await publishVolume(db, 60);
      await publishVolume(db, 95);
      await publishVolume(db, 70);
      const [changed, closed, raised] = (await history()).slice(n);
      expect(changed).toMatchObject({ action: "risk_alerts.updated", metadata: { actual_volume: { from: 80, to: 60 }, detail: { to: expect.stringContaining("40% shortfall") } } });
      expect(closed).toMatchObject({ action: "risk_alerts.mitigated", metadata: { status: { from: "open", to: "mitigated" }, resolution: { to: expect.stringContaining("changed from 60 to 95 MT") }, resolved_at: { from: null } } });
      expect(raised).toMatchObject({ action: "risk_alerts.created", metadata: { detail: expect.stringContaining("30% shortfall"), actual_volume: 70 } });
      expect(await db.as("investorA", "select status, resolution is not null explained from public.risk_alerts order by created_at")).toEqual([{ status: "mitigated", explained: true }, { status: "open", explained: false }]);
    });
    it("can't be deleted, and can't be changed once closed, even by the database owner", async () => {
      await expect(db.as("postgres", "delete from public.risk_alerts")).rejects.toThrow(/cannot be deleted/);
      await publishVolume(db, 95);
      for (const change of ["resolution = 'x'", "status = 'open', resolved_at = null, resolution = null", "actual_volume = 1"]) {
        await expect(db.as("postgres", `update public.risk_alerts set ${change}`), change).rejects.toThrow(/cannot be changed/);
      }
    });
  });
  it("sits beside records that can't be emptied either", async () => {
    for (const table of ["repayments", "risk_alerts", "recommendations", "evidence_files", "monitoring_reports", "transactions"]) {
      await expect(db.as("postgres", `truncate public.${table} cascade`), table).rejects.toThrow(/append-only/);
    }
  });
});
