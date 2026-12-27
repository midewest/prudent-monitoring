import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { isProcurementRisk } from "../../src/lib/calculations";
import { setsVolume } from "../../src/lib/reports/amendments";
import { MODES, ORGS, SEEDED_REPORT, TX, TestDb, USERS, draft, publish, publishVolume, verify } from "./harness";

describe.each(MODES)("reports, verified volume and alerts ($mode)", ({ autoExpose }) => {
  let db: TestDb;
  beforeAll(async () => { db = await TestDb.create(autoExpose); });
  afterAll(() => db.close());
  beforeEach(() => db.begin());
  afterEach(() => db.rollback());

  const report = async (id: string) =>
    (await db.as("postgres", "select * from public.monitoring_reports where id = $1", [id]))[0];
  const volume = async (tx = TX.alpha) =>
    (await db.as("investorA", "select actual_volume::float8 v, verified_report_id r from public.transactions where id = $1", [tx]))[0];
  const alerts = (tx = TX.alpha) =>
    db.as<{ status: string; detail: string }>("prudent",
      "select status, detail from public.risk_alerts where transaction_id = $1 order by created_at, status desc", [tx]);
  const openAlerts = async (tx = TX.alpha) => (await alerts(tx)).filter((a) => a.status === "open");
  const setTerms = (set: string, tx = TX.alpha) =>
    db.affected("prudent", `update public.transactions set ${set} where id = '${tx}'`);

  /** Prudent drafts a correction to a report; returns its id. */
  async function amend(id: string, volume: number | null, { reason = "The weighbridge log was misread" as string | null, tx = TX.alpha, who = "prudent" as "prudent" | "investorA" | "postgres" } = {}) {
    const [row] = await db.as<{ id: string }>(who, `insert into public.monitoring_reports (transaction_id, summary, reported_volume, amends_id, amendment_reason)
      values ($1, 'corrected', $2, $3, $4) returning id`, [tx, volume, id, reason]);
    return row.id;
  }
  const publishAmendment = async (id: string, volume: number | null) => { const next = await amend(id, volume); await verify(db, next); await publish(db, next); return next; };

  describe("amendments", () => {
    it("a published report is corrected by a new one that names it and says why; the original is untouched", async () => {
      const before = await report(SEEDED_REPORT);
      const id = await publishAmendment(SEEDED_REPORT, 92);
      expect(await report(id)).toMatchObject({ amends_id: SEEDED_REPORT, amendment_reason: "The weighbridge log was misread", status: "published" });
      expect(await report(SEEDED_REPORT)).toEqual(before);
      expect(await volume()).toEqual({ v: 92, r: id });
      expect(await openAlerts()).toEqual([]); // 8% short is within the threshold
      const [created] = await db.as<{ metadata: Record<string, unknown> }>("prudent", "select metadata from public.audit_log where entity_id = $1 and action = 'monitoring_reports.created'", [id]);
      expect(created.metadata).toMatchObject({ amends_id: SEEDED_REPORT, amendment_reason: "The weighbridge log was misread" });
      expect(await db.as("prudent", "select action, amends_id from public.audit_trail where entity_id = $1 order by created_at", [id])).toEqual(
        ["created", "verified", "published"].map((step) => ({ action: `monitoring_reports.${step}`, amends_id: SEEDED_REPORT })));
    });
    it("nobody outside Prudent can start one, and its parties see it only once it is published", async () => {
      await expect(amend(SEEDED_REPORT, 90, { who: "investorA" })).rejects.toThrow(/row-level security|permission denied/);
      const id = await amend(SEEDED_REPORT, 90);
      const seen = () => db.as("investorA", "select id from public.monitoring_reports where amends_id = $1", [SEEDED_REPORT]);
      expect(await seen()).toEqual([]);
      await verify(db, id);
      expect(await seen()).toEqual([]);
      await publish(db, id);
      expect(await seen()).toEqual([{ id }]);
    });
    it("needs a published report on the same transaction, and a reason", async () => {
      const waiting = await draft(db, 80), elsewhere = await publishVolume(db, null, TX.horizon);
      await expect(amend(waiting, 80)).rejects.toThrow(/only a published report can be amended/);
      await expect(amend("e0000000-0000-0000-0000-0000000000ff", 80)).rejects.toThrow(/only a published report can be amended/);
      await expect(amend(elsewhere, 80)).rejects.toThrow(/amendment_on_same_tx/);
      for (const reason of [null, "", "  \n"]) await expect(amend(SEEDED_REPORT, 80, { reason }), JSON.stringify(reason)).rejects.toThrow(/amendment_says_why/);
      await expect(db.as("prudent", "insert into public.monitoring_reports (transaction_id, summary, amendment_reason) values ($1, 'x', 'why')", [TX.alpha])).rejects.toThrow(/amendment_says_why/);
    });
    it("a report is amended once; the next correction amends the amendment", async () => {
      const first = await publishAmendment(SEEDED_REPORT, 90);
      await expect(amend(SEEDED_REPORT, 91)).rejects.toThrow(/uq_amended_once/);
      const second = await publishAmendment(first, 91);
      expect(await volume()).toEqual({ v: 91, r: second });
    });
    it("a deleted draft frees the report to be amended again", async () => {
      const id = await amend(SEEDED_REPORT, 90);
      await db.as("prudent", "delete from public.monitoring_reports where id = $1", [id]);
      await publishAmendment(SEEDED_REPORT, 90);
    });
    it("what it amends is fixed, and its reason is fixed once it is verified", async () => {
      const other = await publishVolume(db, 85), id = await amend(SEEDED_REPORT, 90);
      const set = (who: "prudent" | "postgres", change: string) => db.as(who, `update public.monitoring_reports set ${change} where id = '${id}'`);
      await expect(set("prudent", `amends_id = '${other}'`)).rejects.toThrow(/permission denied/);
      for (const target of [`'${other}'`, "null"]) await expect(set("postgres", `amends_id = ${target}`)).rejects.toThrow(/cannot be changed/);
      await set("prudent", "amendment_reason = 'A clearer reason'");
      await verify(db, id);
      await expect(set("prudent", "amendment_reason = 'Another'")).rejects.toThrow(/reopen the report first/);
    });
    it("can't quietly drop a measurement the original stated", async () => {
      const id = await amend(SEEDED_REPORT, null);
      await verify(db, id);
      await expect(publish(db, id)).rejects.toMatchObject({ code: "PT412" });
      expect(await volume()).toEqual({ v: 80, r: SEEDED_REPORT });
      const unmeasured = await publishVolume(db, null); // one that stated none can be amended with none, or with one
      const still = await publishAmendment(unmeasured, null);
      expect(await volume()).toEqual({ v: 80, r: SEEDED_REPORT });
      expect(await volume()).not.toMatchObject({ r: still });
    });
    it("correcting an old report never undoes a newer measurement, however many corrections there are, and the app agrees", async () => {
      const agrees = async (amends: string | null, reported: number | null) => {
        const rows = await db.as<{ id: string; amends: string | null; at: string | null }>("prudent", "select id, amends_id amends, to_char(published_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') at from public.monitoring_reports where transaction_id = $1", [TX.alpha]);
        return setsVolume({ amendsId: amends, reportedVolume: reported }, rows.map((r) => ({ id: r.id, amendsId: r.amends, publishedAt: r.at })), (await volume()).r as string);
      };
      const pause = () => new Promise((resolve) => setTimeout(resolve, 5)); // the app reads to the millisecond
      await pause();
      const newer = await publishVolume(db, 95);
      await pause();
      expect(await agrees(SEEDED_REPORT, 60)).toBe(false);
      const first = await publishAmendment(SEEDED_REPORT, 60);
      expect(await volume()).toEqual({ v: 95, r: newer });
      expect(await agrees(first, 61)).toBe(false);
      await publishAmendment(first, 61); // published after the newer one, but still about the older measurement
      expect(await volume()).toEqual({ v: 95, r: newer });
      expect(await agrees(newer, 96)).toBe(true);
      const corrected = await publishAmendment(newer, 96);
      expect(await volume()).toEqual({ v: 96, r: corrected });
      expect(await agrees(null, 70)).toBe(true);
      const latest = await publishVolume(db, 70);
      expect(await volume()).toEqual({ v: 70, r: latest });
      expect(await agrees(corrected, null)).toBe(false);
    });
  });

  describe("lifecycle", () => {
    it("drafts and verified-but-unpublished reports are invisible and move nothing", async () => {
      const id = await draft(db, 40);
      const before = { volume: await volume(), alerts: await alerts() };
      for (const step of ["draft", "verified"]) {
        if (step === "verified") await verify(db, id);
        for (const who of ["investorA", "alpha"] as const) {
          expect(await db.as(who, "select id from public.monitoring_reports where id = $1", [id]), step).toEqual([]);
        }
        expect({ volume: await volume(), alerts: await alerts() }, step).toEqual(before);
      }
      await publish(db, id);
      expect(await db.as("investorA", "select id from public.monitoring_reports where id = $1", [id])).toHaveLength(1);
      expect(await volume()).toEqual({ v: 40, r: id });
    });
    it("cannot publish without verifying, or repeat a step", async () => {
      const id = await draft(db, 90);
      await expect(publish(db, id)).rejects.toThrow(/not verified/);
      await verify(db, id);
      await expect(verify(db, id)).rejects.toThrow(/not a draft/);
      await publish(db, id);
      await expect(publish(db, id)).rejects.toThrow(/not verified/);
      expect(await report(id)).toMatchObject({
        status: "published", verified_by: USERS.prudent, published_by: USERS.prudent,
      });
    });
    it("status and sign-off fields cannot be written directly", async () => {
      const id = await draft(db, 90);
      for (const set of ["status = 'published'", "status = 'verified'", `verified_by = '${USERS.prudent}'`, "published_at = now()"]) {
        await expect(db.as("prudent", `update public.monitoring_reports set ${set} where id = '${id}'`), set)
          .rejects.toThrow(/permission denied/);
      }
      await expect(db.as("prudent", `insert into public.monitoring_reports (transaction_id, status) values ('${TX.alpha}', 'published')`))
        .rejects.toThrow(/permission denied/);
      await expect(db.as("postgres", `insert into public.monitoring_reports (transaction_id, status) values ('${TX.alpha}', 'published')`))
        .rejects.toThrow(/created as draft/);
      await expect(db.as("postgres", `update public.monitoring_reports set status = 'published' where id = '${id}'`))
        .rejects.toThrow(/invalid report status change/);
    });
    it("drafts are editable; verified reports must be reopened first", async () => {
      const id = await draft(db, 90);
      const edit = (v: number) => db.affected("prudent", "update public.monitoring_reports set reported_volume = $2 where id = $1", [id, v]);
      expect(await edit(85)).toBe(1);
      await verify(db, id);
      await expect(edit(10)).rejects.toThrow(/reopen the report first/);
      await db.as("prudent", "select public.reopen_report($1)", [id]);
      expect(await report(id)).toMatchObject({ status: "draft", verified_by: null, verified_at: null });
      expect(await edit(88)).toBe(1);
      await expect(publish(db, id)).rejects.toThrow(/not verified/);
    });
    it("published reports cannot be edited, reopened or deleted, even by the database owner", async () => {
      for (const who of ["prudent", "postgres"] as const) {
        await expect(db.as(who, `update public.monitoring_reports set reported_volume = 99 where id = '${SEEDED_REPORT}'`)).rejects.toThrow(/cannot be changed/);
        await expect(db.as(who, `delete from public.monitoring_reports where id = '${SEEDED_REPORT}'`)).rejects.toThrow(/only draft/);
      }
      await expect(db.as("prudent", `select public.reopen_report('${SEEDED_REPORT}')`)).rejects.toThrow(/not awaiting publication/);
    });
    it("only Prudent can verify, reopen or publish", async () => {
      const id = await draft(db, 90);
      for (const who of ["investorA", "alpha", "noProfile"] as const) {
        await expect(verify(db, id, who)).rejects.toThrow(/only prudent/);
        await expect(publish(db, id, who)).rejects.toThrow(/only prudent/);
        await expect(db.as(who, "select public.reopen_report($1)", [id])).rejects.toThrow(/only prudent/);
      }
    });
  });

  describe("signing off only what was reviewed", () => {
    const seen = async (id: string) =>
      (await db.as<{ t: string }>("prudent", "select updated_at::text t from public.monitoring_reports where id = $1", [id]))[0].t;
    const signOff = (step: "verify" | "publish", id: string, version: string | null) =>
      db.as("prudent", `select public.${step}_report($1, $2::timestamptz)`, [id, version]);
    const attach = (id: string) =>
      db.as("prudent", "insert into public.evidence_files (report_id, storage_path, file_name) values ($1, $2, 'a.pdf')", [id, `${id}/a.pdf`]);
    const changed = { code: "PT409" };

    it("refuses to verify a draft whose figure or evidence changed after it was opened", async () => {
      const id = await draft(db, 80);
      const opened = await seen(id);
      await db.as("prudent", "update public.monitoring_reports set reported_volume = 800 where id = $1", [id]);
      await expect(signOff("verify", id, opened)).rejects.toMatchObject(changed);
      const reopened = await seen(id);
      await attach(id);
      await expect(signOff("verify", id, reopened)).rejects.toMatchObject(changed);
      const withEvidence = await seen(id);
      await db.as("prudent", "delete from public.evidence_files where report_id = $1", [id]);
      await expect(signOff("verify", id, withEvidence)).rejects.toMatchObject(changed);
      await expect(signOff("verify", id, null)).rejects.toMatchObject(changed);
      expect(await report(id)).toMatchObject({ status: "draft", verified_by: null });
      await signOff("verify", id, await seen(id));
    });
    it("gives every change its own version, even within one clock tick or after the clock is set back", async () => {
      const id = await draft(db, 80);
      await db.as("postgres", "alter table public.monitoring_reports disable trigger trg_guard_report");
      await db.as("postgres", "update public.monitoring_reports set updated_at = now() + interval '1 hour' where id = $1", [id]);
      await db.as("postgres", "alter table public.monitoring_reports enable trigger trg_guard_report");
      const versions = [await seen(id)];
      for (let i = 0; i < 5; i++) {
        await db.as("prudent", "update public.monitoring_reports set reported_volume = $2 where id = $1", [id, i]);
        versions.push(await seen(id));
      }
      expect(new Set(versions).size).toBe(6);
      await expect(signOff("verify", id, versions[4])).rejects.toMatchObject(changed);
      await signOff("verify", id, versions[5]);
    });
    it("refuses to publish if the report was reopened, changed and verified again meanwhile", async () => {
      const id = await draft(db, 80);
      await verify(db, id);
      const opened = await seen(id);
      await db.as("prudent", "select public.reopen_report($1)", [id]);
      await db.as("prudent", "update public.monitoring_reports set reported_volume = 800 where id = $1", [id]);
      await verify(db, id);
      await expect(signOff("publish", id, opened)).rejects.toMatchObject(changed);
      expect(await volume()).toEqual({ v: 80, r: SEEDED_REPORT });
    });
  });

  it("shows investors and investees nothing at all of a report until it is published", async () => {
    const everything = async (who: "investorA" | "investorB" | "alpha") => {
      const rows: Record<string, unknown> = {};
      for (const table of ["organizations", "transactions", "milestones", "monitoring_reports", "evidence_files", "repayments",
        "risk_alerts", "recommendations", "commodity_prices", "audit_log"]) {
        rows[table] = await db.as(who, `select * from public.${table} order by id`);
      }
      rows.files = await db.as(who, "select name from storage.objects order by name");
      return rows;
    };
    const parties = async () => ({ investorA: await everything("investorA"), investorB: await everything("investorB"), alpha: await everything("alpha") });
    const before = await parties();

    const id = await draft(db, 40);
    const path = `${id}/photo.jpg`;
    const steps: Record<string, () => Promise<unknown>> = {
      drafted: async () => {},
      edited: () => db.as("prudent", "update public.monitoring_reports set reported_volume = 45, findings = 'secret' where id = $1", [id]),
      "evidence added": async () => {
        await db.as("prudent", "insert into storage.objects (bucket_id, name) values ('evidence', $1)", [path]);
        await db.as("prudent", "insert into public.evidence_files (report_id, storage_path, file_name) values ($1, $2, 'photo.jpg')", [id, path]);
      },
      verified: () => verify(db, id),
      reopened: () => db.as("prudent", "select public.reopen_report($1)", [id]),
      "verified again": () => verify(db, id),
    };
    for (const [name, step] of Object.entries(steps)) {
      await step();
      expect(await parties(), name).toEqual(before);
    }

    await publish(db, id);
    const after = await parties();
    expect(after.investorB).toEqual(before.investorB);
    for (const party of [after.investorA, after.alpha]) {
      expect(party.transactions).toContainEqual(expect.objectContaining({ id: TX.alpha, actual_volume: "45.000", verified_report_id: id }));
      expect(party.monitoring_reports).toContainEqual(expect.objectContaining({ id, status: "published", reported_volume: "45.000" }));
      expect(party.files).toEqual([{ name: path }]);
    }
  }, 20_000); // it reads every table many times over, which is slow on a busy computer

  describe("verified volume", () => {
    it("cannot be set outside publication", async () => {
      await expect(setTerms("actual_volume = 100")).rejects.toThrow(/permission denied/);
      await expect(setTerms("verified_report_id = null")).rejects.toThrow(/permission denied/);
      await expect(db.as("prudent", `insert into public.transactions (investee_org_id, investor_org_id, commodity, capital_deployed, actual_volume)
        values ('${ORGS.alpha}', '${ORGS.investorA}', 'x', 1, 5)`)).rejects.toThrow(/permission denied/);
      await expect(db.as("postgres", `update public.transactions set actual_volume = 5 where id = '${TX.horizon}'`))
        .rejects.toThrow(/tx_volume_has_report/);
      expect(await volume()).toEqual({ v: 80, r: SEEDED_REPORT });
    });
    it("must be the figure in a published report on the same transaction, whoever sets it", async () => {
      const point = (report: string, value: number, tx = TX.alpha) =>
        db.as("postgres", "update public.transactions set actual_volume = $2, verified_report_id = $1 where id = $3", [report, value, tx]);
      const id = await draft(db, 95);
      const refused = /must be the figure in a published report/;
      await expect(point(id, 95)).rejects.toThrow(refused); // draft
      await verify(db, id);
      await expect(point(id, 95)).rejects.toThrow(refused); // verified, not published
      await publish(db, id);
      await expect(point(id, 96)).rejects.toThrow(refused); // a different figure
      await expect(point(id, 95, TX.horizon)).rejects.toThrow(refused); // another transaction
      await expect(db.as("postgres", `insert into public.transactions (investee_org_id, investor_org_id, commodity, capital_deployed, actual_volume, verified_report_id)
        values ('${ORGS.alpha}', '${ORGS.investorA}', 'x', 1, 95, '${id}')`)).rejects.toThrow(refused);
      expect(await volume()).toEqual({ v: 95, r: id });
    });
    it("comes from the report published last, not the one drafted last", async () => {
      const [first, second] = [await draft(db, 70), await draft(db, 60)];
      for (const id of [second, first]) { await verify(db, id); await publish(db, id); }
      expect(await volume()).toEqual({ v: 70, r: first });
      const [{ id }] = await db.as<{ id: string }>("postgres", `select id from public.monitoring_reports
        where transaction_id = '${TX.alpha}' and status = 'published' order by published_at desc limit 1`);
      expect(id).toBe(first);
    });
    it("is left alone by a report without a measurement", async () => {
      await publishVolume(db, null);
      expect(await volume()).toEqual({ v: 80, r: SEEDED_REPORT });
    });
  });

  describe("risk alerts", () => {
    it("the seeded alert states expected, actual, deviation, threshold and why it fired", async () => {
      expect(await db.as("investorA", "select status, is_verified, auto_generated, detail from public.risk_alerts")).toEqual([{
        status: "open", is_verified: true, auto_generated: true,
        detail: "Verified procurement is 80 MT against 100 MT expected, a 20% shortfall. This alert was raised because the shortfall exceeds the 10% threshold set for this transaction.",
      }]);
    });
    /** Every alert as an investor would see it, oldest first. */
    const shown = (tx = TX.alpha) => db.as("investorA", `select status, report_id, expected_volume::float8 expected, actual_volume::float8 actual, unit,
      deviation_pct::float8 deviation, threshold_pct::float8 threshold, resolution from public.risk_alerts where transaction_id = $1 order by created_at, status desc`, [tx]);
    const seeded = { status: "open", report_id: SEEDED_REPORT, expected: 100, actual: 80, unit: "MT", deviation: 20, threshold: 10, resolution: null };

    it("carries its figures and the published report they came from, and keeps them in step", async () => {
      expect(await shown()).toEqual([seeded]);
      const id = await publishVolume(db, 70);
      expect(await shown()).toEqual([{ ...seeded, report_id: id, actual: 70, deviation: 30 }]);
      await setTerms("deviation_threshold_pct = 15, expected_volume = 140");
      expect(await shown()).toEqual([{ ...seeded, report_id: id, actual: 70, expected: 140, deviation: 50, threshold: 15 }]);
    });
    it("stays one alert however often the same figure is published, and follows the latest report", async () => {
      let id = "";
      for (let i = 0; i < 4; i++) id = await publishVolume(db, 80);
      expect(await shown()).toEqual([{ ...seeded, report_id: id }]);
    });
    it("says why it closed, so a raised threshold never looks like goods arriving", async () => {
      await setTerms("deviation_threshold_pct = 25");
      expect((await shown())[0]).toMatchObject({ status: "mitigated", deviation: 20, threshold: 25,
        resolution: "The alert threshold was changed from 10% to 25%. Verified procurement is 80 MT against 100 MT expected, a 20% shortfall, which is within the 25% threshold." });
      await setTerms("deviation_threshold_pct = 10");
      const id = await publishVolume(db, 100);
      const [closed, latest] = await shown();
      expect(closed).toMatchObject({ status: "mitigated", threshold: 25 }); // history is kept
      expect(latest).toMatchObject({ status: "mitigated", report_id: id, actual: 100, deviation: 0,
        resolution: "Verified procurement changed from 80 to 100 MT. Verified procurement is 100 MT against 100 MT expected, which is on target." });
      await publishVolume(db, 60);
      await publishVolume(db, 102.5);
      expect((await shown())[2].resolution).toBe("Verified procurement changed from 60 to 102.5 MT. Verified procurement is 102.5 MT against 100 MT expected, which is 2.5% above target.");
      await publishVolume(db, 60);
      expect((await shown()).map((a) => a.status)).toEqual(["mitigated", "mitigated", "mitigated", "open"]);
    });
    it("shows a shortfall just above the threshold as above it", async () => {
      await setTerms("expected_volume = 88.892"); // 80 MT is 10.0031% short
      expect((await openAlerts())[0].detail).toMatch(/a 10\.003\d*% shortfall.* exceeds the 10% threshold/);
    });
    it("repeat breaches refresh the one open alert", async () => {
      await publishVolume(db, 80);
      expect(await openAlerts()).toHaveLength(1);
      await publishVolume(db, 70);
      const open = await openAlerts();
      expect(open).toHaveLength(1);
      expect(open[0].detail).toMatch(/70 MT against 100 MT expected, a 30% shortfall/);
      expect(await alerts()).toHaveLength(1);
    });
    it("a second open automatic alert is impossible at the database level", async () => {
      const copy = (columns: string) => db.as("postgres", `insert into public.risk_alerts (transaction_id, title, detail, auto_generated, ${columns})
        select transaction_id, title, detail, auto_generated, ${columns} from public.risk_alerts`);
      await expect(copy("report_id, expected_volume, actual_volume, unit, threshold_pct")).rejects.toThrow(/uq_open_alert_of_each_kind/);
      await expect(copy("unit")).rejects.toThrow(/alert_shows_its_figures/);
    });
    it("recalculates when the threshold or expected volume changes", async () => {
      await setTerms("deviation_threshold_pct = 20"); // exactly at threshold is not a breach
      expect(await openAlerts()).toEqual([]);
      await setTerms("deviation_threshold_pct = 15");
      expect((await openAlerts())[0].detail).toMatch(/exceeds the 15% threshold/);
      await setTerms("expected_volume = 82");
      expect(await openAlerts()).toEqual([]);
      await setTerms("expected_volume = 160");
      expect((await openAlerts())[0].detail).toMatch(/a 50% shortfall/);
    });
    it("clears when a new report is back within threshold", async () => {
      await publishVolume(db, 95);
      expect((await alerts()).map((a) => a.status)).toEqual(["mitigated"]);
    });
    it("cannot be closed by hand while the shortfall is still there", async () => {
      await expect(db.as("prudent", "update public.risk_alerts set status = 'mitigated'")).rejects.toThrow(/permission denied/);
      await expect(db.as("postgres", "update public.risk_alerts set status = 'mitigated'")).rejects.toThrow(/alert_closed_with_reason/);
      expect(await shown()).toEqual([seeded]);
    });
    it("cannot be left quoting an expected volume that was removed", async () => {
      await expect(setTerms("expected_volume = null")).rejects.toThrow(/cannot be removed while a procurement alert is open/);
      expect(await shown()).toEqual([seeded]);
      await publishVolume(db, 95);
      await setTerms("expected_volume = null");
      expect(await openAlerts()).toEqual([]);
    });
    it("uses the transaction's own unit", async () => {
      const [{ id }] = await db.as<{ id: string }>("prudent", `insert into public.transactions
        (investee_org_id, investor_org_id, commodity, capital_deployed, expected_volume, unit)
        values ('${ORGS.alpha}', '${ORGS.investorA}', 'Cocoa', 1, 400, 'bags') returning id`);
      await publishVolume(db, 100, id);
      expect((await openAlerts(id))[0].detail).toMatch(/100 bags against 400 bags/);
    });
    it("Prudent cannot write alerts by hand or edit their text", async () => {
      await expect(db.as("prudent", `insert into public.risk_alerts (transaction_id, title, detail) values ('${TX.alpha}', 'x', 'x')`)).rejects.toThrow(/permission denied/);
      await expect(db.as("prudent", "update public.risk_alerts set detail = 'fine'")).rejects.toThrow(/permission denied/);
    });
    it("agrees with isProcurementRisk in calculations.ts", async () => {
      for (const [expected, actual, threshold] of [[100, 80, 10], [100, 90, 10], [100, 89.9, 10], [100, 120, 0], [250, 0, 99], [250, 0, 100], [3, 2, 33.33], [3, 2, 33.34],
        [999_999_999_999, 899_999_999_999.1, 10], [999_999_999_999, 899_999_999_999.099, 10], [0.001, 0, 100], [0.003, 0.002, 33.33]]) {
        await setTerms(`expected_volume = ${expected}, deviation_threshold_pct = ${threshold}`);
        await publishVolume(db, actual);
        expect((await openAlerts()).length === 1, `${expected}/${actual}/${threshold}`).toBe(isProcurementRisk(expected, actual, threshold));
      }
    });
  });

  it.each(["transactions", "risk_alerts", "audit_log"])("publication is all-or-nothing when the %s write fails", async (table) => {
    const id = await draft(db, 60);
    await verify(db, id);
    const state = async () => ({
      report: await report(id), volume: await volume(), alerts: await alerts(),
      audit: await db.as("postgres", "select count(*)::int n from public.audit_log"),
    });
    const before = await state();
    await db.as("postgres", `create function pg_temp.fail() returns trigger language plpgsql as $$ begin raise exception 'simulated failure'; end $$`);
    await db.as("postgres", `create trigger zz_fail before insert or update on public.${table} for each row execute function pg_temp.fail()`);
    await expect(publish(db, id)).rejects.toThrow(/simulated failure/);
    expect(await state()).toEqual(before);
    await db.as("postgres", `drop trigger zz_fail on public.${table}`);
    await publish(db, id);
    expect((await volume()).v).toBe(60);
  });
});
