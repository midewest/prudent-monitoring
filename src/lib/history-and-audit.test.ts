import "next/dist/server/node-environment-baseline";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { draft, ORGS, publish, publishVolume, repay, reverse, SEEDED_REPORT, TestDb, TX, USERS, verify } from "../../supabase/tests/harness";
import { databaseUsers, dataApi } from "@/test/data-api";
import { startFakeSupabase } from "@/test/fake-supabase";
import { markup, words as text } from "@/test/render";
import type { AuditEntry } from "./audit/data";
import { describe as inWords } from "./audit/describe";

/** The app's real queries and read-only pages, with the real Supabase client, over the project's real SQL. */
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({
  getAll: () => [...jar].map(([name, value]) => ({ name, value })),
  set: (name: string, value: string, options?: { maxAge?: number }) => { if (options?.maxAge === 0) jar.delete(name); else jar.set(name, value); },
}) }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw Object.assign(new Error("redirect"), { to }); },
  notFound: () => { throw new Error("not found"); },
}));

let db: TestDb;
let supabase: Awaited<ReturnType<typeof startFakeSupabase>>;
let app: {
  auth: typeof import("./auth/actions"); audit: typeof import("./audit/data");
  pages: typeof import("@/components/party/overview") & typeof import("@/components/party/transaction") & typeof import("@/components/party/report");
};
beforeAll(async () => {
  db = await TestDb.create(true);
  supabase = await startFakeSupabase(databaseUsers, 0, await dataApi(db));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabase.url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "fake-publishable-key");
  app = {
    auth: await import("./auth/actions"), audit: await import("./audit/data"),
    pages: { ...await import("@/components/party/overview"), ...await import("@/components/party/transaction"), ...await import("@/components/party/report") },
  };
});
afterAll(async () => { await supabase.close(); await db.close(); });
beforeEach(async () => {
  await db.begin();
  await db.as("postgres", "update public.profiles set full_name = 'Prudence Staff' where id = $1", [USERS.prudent]);
});
afterEach(() => db.rollback());

type Person = Exclude<keyof typeof USERS, "noProfile">;
async function signIn(name: Person) {
  jar.clear();
  const form = new FormData();
  form.set("email", `${name.toLowerCase()}@demo.test`);
  form.set("password", "offline-tests-only");
  await app.auth.signIn(null, form).catch((error) => { if (!("to" in error)) throw error; });
  expect(jar.size).toBeGreaterThan(0);
}
const recommend = (text: string) => db.as<{ id: string }>("prudent", "insert into public.recommendations (transaction_id, report_id, text) values ($1, $2, $3) returning id", [TX.alpha, SEEDED_REPORT, text]);
describe("the audit trail", () => {
  const titles = (entries: AuditEntry[]) => entries.map((entry) => inWords(entry).title);

  it("says who did what to which record, when, and what changed", async () => {
    const report = await publishVolume(db, 60);
    const repayment = await repay(db, "5000000.50");
    await reverse(db, repayment, { reason: "Wrong transaction" });
    await db.as("prudent", "update public.transactions set deviation_threshold_pct = 45 where id = $1", [TX.alpha]);
    await signIn("prudent");
    const { entries } = await app.audit.listAudit({ transactionId: TX.alpha });
    const recent = entries.slice(0, 9);
    expect(recent.map((entry) => [entry.actor, ...Object.values(inWords(entry)).flatMap((part) => (typeof part === "string" ? [part] : part.map((c) => `${c.label}: ${c.from ? `${c.from} to ` : ""}${c.to}`)))])).toEqual([
      ["Prudence Staff", "Risk alert closed", "Why: The alert threshold was changed from 10% to 45%. Verified procurement is 60 MT against 100 MT expected, a 40% shortfall, which is within the 45% threshold."],
      ["Prudence Staff", "Monitoring terms changed", "Alert threshold: 10% to 45%"],
      ["Prudence Staff", "Repayment reversed", "Amount: -₦5,000,000.50", "Reason: Wrong transaction"],
      ["Prudence Staff", "Repayment recorded", "Amount: ₦5,000,000.50"],
      ["Prudence Staff", "Open risk alert updated", "Verified volume: 80 MT to 60 MT", "Shortfall: 20% to 40%"],
      ["Prudence Staff", "Verified volume updated", "Verified volume: 80 MT to 60 MT"],
      ["Prudence Staff", "Report published"],
      ["Prudence Staff", "Report verified"],
      ["Prudence Staff", "Report drafted", "Reported volume: 60 MT"],
    ]);
    expect(recent[6]).toMatchObject({ record: "test", reportId: report, transaction: { id: TX.alpha, name: "Alpha Commodities, Sesame" } });
    expect(Date.parse(recent[0].at)).toBeGreaterThanOrEqual(Date.parse(recent[8].at));
    expect(entries.at(-1)).toMatchObject({ actor: "Database administrator", action: "transactions.created" });
  });
  it("pages through every entry exactly once", async () => {
    await signIn("prudent");
    const all = (await db.as<{ id: string }>("prudent", "select id from public.audit_log")).map((row) => row.id);
    const seen: string[] = [];
    const { pages, total } = await app.audit.listAudit({ size: 4 });
    for (let page = 1; page <= pages; page++) seen.push(...(await app.audit.listAudit({ page, size: 4 })).entries.map((entry) => entry.id));
    expect(total).toBe(all.length);
    expect(seen.toSorted()).toEqual(all.toSorted());
  });
  it("follows a recommendation, and names a deleted draft without linking to it", async () => {
    const [{ id }] = await recommend("Visit again.");
    for (const status of ["in_progress", "done", "in_progress", "withdrawn"]) await db.as("prudent", "update public.recommendations set status = $2::text::public.recommendation_status where id = $1", [id, status]);
    const gone = await draft(db, 5);
    await db.as("prudent", "delete from public.monitoring_reports where id = $1", [gone]);
    await signIn("prudent");
    const { entries } = await app.audit.listAudit({ size: 7 });
    expect(titles(entries)).toEqual(["Draft report deleted", "Report drafted", "Recommendation withdrawn", "Recommendation reopened", "Recommendation marked as done", "Recommendation started", "Recommendation added"]);
    expect(entries.slice(0, 2)).toMatchObject([{ record: "test", reportId: null }, { record: "test", reportId: null }]);
    expect(entries[2].record).toBe("Visit again.");
  });
  it("has words for everything the database records, and shows no internal ids", async () => {
    await publishVolume(db, 95);
    await signIn("prudent");
    const { entries } = await app.audit.listAudit({ size: 500 });
    for (const entry of entries) {
      const { title, changes } = inWords(entry);
      expect(title, entry.action).not.toBe(entry.action.replace(/[._]/g, " "));
      expect(JSON.stringify(changes), entry.action).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-|\[object|undefined|NaN/);
    }
  });
  it("names the organisation behind each attempt to open evidence, even if the person has no name", async () => {
    const report = await draft(db, 60);
    const [{ id }] = await db.as<{ id: string }>("prudent", "insert into public.evidence_files (report_id, storage_path, file_name) values ($1::uuid, $2, 'Ticket.pdf') returning id", [report, `${report}/a.pdf`]);
    await db.as("postgres", "update public.profiles set full_name = 'Ada' where id = $1", [USERS.investorB]);
    await db.as("postgres", "update public.profiles set full_name = null where id = $1", [USERS.alpha]);
    await db.as("postgres", "update public.profiles set full_name = 'Investor A' where id = $1", [USERS.investorA]);
    for (const who of ["investorB", "alpha", "investorA", "prudent"] as const) await db.as(who, "select public.record_evidence_access($1)", [id]);
    await signIn("prudent");
    expect((await app.audit.listAudit({ size: 4 })).entries.map((entry) => `${entry.actor}: ${inWords(entry).title}`)).toEqual([
      "Prudence Staff: Evidence opened", "Investor A: Evidence access refused", "Unnamed user, Alpha Commodities: Evidence access refused", "Ada, Investor B: Evidence access refused",
    ]);
  });
  it("is empty for everyone else", async () => {
    for (const who of ["investorA", "investorB", "alpha"] as const) {
      await signIn(who);
      expect(await app.audit.listAudit({ transactionId: TX.alpha }), who).toMatchObject({ entries: [], total: 0 });
      expect(await app.audit.listAudit(), who).toMatchObject({ entries: [], total: 0 });
    }
  });
});

describe("the investor's and investee's pages", () => {
  /** Alpha after some activity, including things only Prudent may know. */
  async function activity() {
    const published = await publishVolume(db, 60);
    await reverse(db, await repay(db, 5_000_000), { reason: "Entered twice" });
    await repay(db, 10_000_000);
    await recommend("Procure the remaining 40 MT.");
    const secret = await draft(db, 11);
    await db.as("prudent", "update public.monitoring_reports set summary = 'Unpublished suspicion' where id = $1", [secret]);
    const checked = await draft(db, 12);
    await db.as("prudent", "update public.monitoring_reports set summary = 'Unpublished suspicion' where id = $1", [checked]);
    await verify(db, checked);
    return { published, secret, checked };
  }
  const PRIVATE = /Unpublished suspicion|Prudence Staff|\b1[12] MT|Investor B|Meridian|Lithium/;

  it("show the same position as the records, and nothing that is private to Prudent", async () => {
    const { published } = await activity();
    for (const [who, role] of [["investorA", "investor"], ["alpha", "investee"]] as const) {
      await signIn(who);
      const overview = await text(app.pages.PartyOverview({ role }));
      const transaction = await text(app.pages.PartyTransaction({ role, id: TX.alpha }));
      const report = await text(app.pages.PartyReport({ role, id: published }));
      expect(overview, who).toContain(role === "investor" ? "Outstanding exposure ₦120,000,000" : "Outstanding principal ₦70,000,000");
      expect(overview, who).toContain("40% shortfall");
      expect(transaction, who).toContain("₦70,000,000");
      for (const words of ["Verified procurement is 60 MT against 100 MT expected", "Later reversed", "Entered twice", "Procure the remaining 40 MT.", "Open risk alert updated", "Repayment reversed"]) {
        expect(transaction, `${who}: ${words}`).toContain(words);
      }
      expect(report, who).toContain("Verified volume 60 MT");
      for (const page of [overview, transaction, report]) {
        expect(page, who).not.toMatch(PRIVATE);
        expect(page, who).not.toMatch(/Record a repayment|Reverse |Withdraw|Mark as done|New report|Change monitoring/);
      }
    }
  });
  it("tell an investee which investor has access, and nothing about other investors or investees", async () => {
    const { published } = await activity();
    await signIn("alpha");
    for (const page of [app.pages.PartyOverview({ role: "investee" }), app.pages.PartyTransaction({ role: "investee", id: TX.alpha }), app.pages.PartyReport({ role: "investee", id: published })]) {
      const html = await markup(page);
      expect(html).not.toMatch(/Investor B|Horizon|Soybeans/);
      expect(html).not.toContain(ORGS.investorA);
    }
    expect(await text(app.pages.PartyOverview({ role: "investee" }))).toContain("Investor A");
    const transaction = await text(app.pages.PartyTransaction({ role: "investee", id: TX.alpha }));
    expect(transaction).toContain("Financed by Investor A");
    expect(transaction).toMatch(/Who has access Investor A.*can't be removed from this account/);
  });
  it("don't exist for someone else's transaction or report, or for one not published yet", async () => {
    const { published, secret, checked } = await activity();
    const [transaction, report] = [(id: string) => app.pages.PartyTransaction({ role: "investor", id }), (id: string) => app.pages.PartyReport({ role: "investor", id })];
    await signIn("investorB");
    expect(await text(app.pages.PartyOverview({ role: "investor" }))).not.toMatch(/Alpha|Sesame|Horizon|40%/);
    await Promise.all([transaction(TX.alpha), report(published), report(SEEDED_REPORT)].map((page) => expect(page).rejects.toThrow("not found")));
    await signIn("investorA");
    await Promise.all([transaction(TX.meridian), transaction(randomUUID()), transaction("x"), report(secret), report(checked)].map((page) => expect(page).rejects.toThrow("not found")));
  });
  it("link an amended report and its amendment to each other, with the reason, once it is published", async () => {
    const [{ id }] = await db.as<{ id: string }>("prudent", "insert into public.monitoring_reports (transaction_id, summary, reported_volume, amends_id, amendment_reason) values ($1, 'Recounted', 92, $2, 'A ticket was missed') returning id", [TX.alpha, SEEDED_REPORT]);
    const pages = async (role: "investor" | "investee") => ({
      original: await markup(app.pages.PartyReport({ role, id: SEEDED_REPORT })), home: await text(app.pages.PartyOverview({ role })), deal: await text(app.pages.PartyTransaction({ role, id: TX.alpha })),
    });
    for (const [who, role] of [["investorA", "investor"], ["alpha", "investee"]] as const) {
      await signIn(who);
      expect(JSON.stringify(await pages(role)), who).not.toMatch(/mend(ed|ment)|Recounted|ticket was missed/);
    }
    await verify(db, id);
    await publish(db, id);
    for (const [who, role] of [["investorA", "investor"], ["alpha", "investee"]] as const) {
      await signIn(who);
      const { original, home, deal } = await pages(role), amendment = await markup(app.pages.PartyReport({ role, id }));
      expect(original, who).toContain("This report has been amended.");
      expect(original, who).toContain(`href="/${role}/reports/${id}"`);
      expect(amendment, who).toContain("Amended monitoring report");
      expect(amendment, who).toContain(`href="/${role}/reports/${SEEDED_REPORT}"`);
      for (const page of [original, amendment, deal]) expect(page, who).toContain("A ticket was missed");
      for (const page of [home, deal]) expect(page, who).toMatch(/Amendment\b[^]*Amended since\b/);
      expect(deal, who).toContain("Amended monitoring report published");
    }
  });
  it("keep a closed alert in the history, with when and why", async () => {
    await publishVolume(db, 95);
    await signIn("investorA");
    const page = await text(app.pages.PartyTransaction({ role: "investor", id: TX.alpha }));
    expect(page).toContain("No alert is open.");
    expect(page).toContain("Closed alerts Procurement shortfall, raised");
    const history = page.slice(page.lastIndexOf("History"));
    const order = ["Risk alert closed Why: Verified procurement changed from 80 to 95 MT.", "Monitoring report published test Verified volume: 95 MT", "Risk alert raised", "Transaction created Capital: ₦100,000,000"];
    expect(order.map((words) => history.indexOf(words))).toEqual(order.map((words) => history.indexOf(words)).toSorted((a, b) => a - b));
    for (const words of order) expect(history).toContain(words);
  });
});
