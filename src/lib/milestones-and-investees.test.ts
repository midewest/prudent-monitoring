import "next/dist/server/node-environment-baseline";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ORGS, publishVolume, repay, reverse, SEEDED_REPORT, TestDb, TX, USERS } from "../../supabase/tests/harness";
import { databaseUsers, dataApi } from "@/test/data-api";
import { startFakeSupabase } from "@/test/fake-supabase";
import { words as text } from "@/test/render";
import { describe as inWords } from "./audit/describe";

/** The app's real actions and pages, with the real Supabase client, over the project's real SQL. */
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({
  getAll: () => [...jar].map(([name, value]) => ({ name, value })),
  set: (name: string, value: string, options?: { maxAge?: number }) => { if (options?.maxAge === 0) jar.delete(name); else jar.set(name, value); },
}) }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
// Only this is fixed, so what is overdue in the demo scenario doesn't depend on when the tests run.
vi.mock("@/lib/format", async (original) => ({ ...(await original<typeof import("./format")>()), todayInLagos: () => "2026-12-26" }));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: (to: string) => { throw Object.assign(new Error("redirect"), { to }); },
  notFound: () => { throw new Error("not found"); },
}));

let db: TestDb;
let supabase: Awaited<ReturnType<typeof startFakeSupabase>>;
let app: {
  auth: typeof import("./auth/actions"); milestones: typeof import("./milestones/actions"); list: typeof import("./milestones/data");
  investees: typeof import("./investees/actions"); transactions: typeof import("./transactions/actions") & typeof import("./transactions/data"); audit: typeof import("./audit/data");
};
beforeAll(async () => {
  db = await TestDb.create(true);
  supabase = await startFakeSupabase(databaseUsers, 0, await dataApi(db));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabase.url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "fake-publishable-key");
  app = {
    auth: await import("./auth/actions"), milestones: await import("./milestones/actions"), list: await import("./milestones/data"),
    investees: await import("./investees/actions"), transactions: { ...await import("./transactions/actions"), ...await import("./transactions/data") }, audit: await import("./audit/data"),
  };
});
afterAll(async () => { await supabase.close(); await db.close(); });
beforeEach(async () => { await db.begin(); await signIn("prudent"); });
afterEach(() => { vi.unstubAllGlobals(); return db.rollback(); });

const orRedirect = async <T>(work: Promise<T>) => work.catch((error) => {
  if (error instanceof Error && "to" in error) return { redirectedTo: String(error.to) };
  throw error;
});
async function signIn(name: Exclude<keyof typeof USERS, "noProfile">) {
  jar.clear();
  await orRedirect(app.auth.signIn(null, formOf({ email: `${name.toLowerCase()}@demo.test`, password: "offline-tests-only" })));
  expect(jar.size).toBeGreaterThan(0);
}
const formOf = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
};
const rows = (table: string, id: string) => db.as("postgres", `select * from public.${table} where id = $1`, [id]);
const params = <T>(value: T) => ({ params: Promise.resolve(value), searchParams: Promise.resolve({}) }) as never;
const WAREHOUSE = "f0000000-0000-0000-0000-000000000011", PROCURED = "f0000000-0000-0000-0000-000000000012", FIRST_REPAYMENT = "f0000000-0000-0000-0000-000000000013";
const SUPPLY = "f0000000-0000-0000-0000-000000000021";

describe("milestones", () => {
  const add = (fields: Record<string, string> = {}) => {
    const valid = { id: randomUUID(), transaction: TX.alpha, title: "Export licence granted", measure: "report", due: "2027-02-01" };
    return orRedirect(app.milestones.addMilestone(null, formOf({ ...valid, ...fields })));
  };
  const complete = (fields: Record<string, string> = {}) =>
    orRedirect(app.milestones.completeMilestone(null, formOf({ id: SUPPLY, transaction: TX.horizon, report: SEEDED_REPORT, completed: "2026-12-20", ...fields })));
  const move = (id: string, to: string) => app.milestones.moveMilestone(null, formOf({ id, to }));
  const stands = async () => {
    const transaction = await app.transactions.getTransaction(TX.alpha);
    return Object.fromEntries((await app.list.listMilestones([transaction!])).map((m) => [m.id, m.state]));
  };

  it("follow the verified volume and repayments, both ways, without anyone touching them", async () => {
    expect(await stands()).toMatchObject({ [WAREHOUSE]: "met", [PROCURED]: "overdue", [FIRST_REPAYMENT]: "met" });
    await db.as("prudent", "insert into public.monitoring_reports (transaction_id, reported_volume) values ($1, 100)", [TX.alpha]);
    expect(await stands(), "a draft counts for nothing").toMatchObject({ [PROCURED]: "overdue" });
    await publishVolume(db, 100);
    expect(await stands()).toMatchObject({ [PROCURED]: "met" });
    await publishVolume(db, 90);
    expect(await stands()).toMatchObject({ [PROCURED]: "overdue" });
    const [{ id }] = await db.as<{ id: string }>("postgres", "select id from public.repayments where transaction_id = $1", [TX.alpha]);
    await reverse(db, id);
    expect(await stands()).toMatchObject({ [FIRST_REPAYMENT]: "overdue" });
    await repay(db, 20_000_000);
    expect(await stands()).toMatchObject({ [FIRST_REPAYMENT]: "met" });
  });

  it("are saved with only the target that was chosen, once, and are audited", async () => {
    const id = randomUUID();
    const fields = { id, measure: "volume", volume: "95.5", repaid: "7" };
    expect(await Promise.all([add(fields), add(fields)])).toEqual(Array(2).fill({ redirectedTo: `/prudent/transactions/${TX.alpha}` }));
    expect(await rows("milestones", id)).toMatchObject([{ title: "Export licence granted", target_volume: "95.500", target_repaid: null, status: "pending", created_by: USERS.prudent }]);
    const [entry] = (await app.audit.listAudit({ transactionId: TX.alpha, size: 1 })).entries;
    expect(entry.record).toBe("Export licence granted");
    expect(inWords(entry)).toEqual({ title: "Milestone agreed", changes: [{ label: "Due", to: "1 Feb 2027" }, { label: "Verified procurement", to: "95.5 MT" }] });
  });
  it.each([
    [{ title: " " }, "title"], [{ title: "x".repeat(121) }, "title"], [{ due: "" }, "due"], [{ due: "2027-02-30" }, "due"], [{ measure: "hope" }, "measure"],
    [{ measure: "volume" }, "volume"], [{ measure: "volume", volume: "0" }, "volume"], [{ measure: "repaid", repaid: "abc" }, "repaid"], [{ measure: "repaid", repaid: "100,000,001" }, "repaid"],
  ] as [Record<string, string>, string][])("explain what is wrong with %j", async (fields, field) => {
    const state = await add(fields) as { errors: Record<string, string> };
    expect(Object.keys(state.errors)).toEqual([field]);
    expect(await db.as("postgres", "select 1 from public.milestones where transaction_id = $1", [TX.alpha])).toHaveLength(5);
  });

  it("are completed by a published report on the same transaction, then reopened or withdrawn", async () => {
    expect(await complete()).toMatchObject({ errors: { report: expect.stringContaining("published report on this transaction") } });
    const report = await publishVolume(db, 5, TX.horizon);
    expect(await complete({ report, completed: "2027-01-01" })).toMatchObject({ errors: { completed: "This can't be in the future." } });
    expect(await complete({ report, transaction: TX.alpha })).toMatchObject({ outdated: true });
    expect(await complete({ report })).toEqual({ redirectedTo: `/prudent/transactions/${TX.horizon}` });
    expect(await complete({ report })).toMatchObject({ outdated: true });
    expect(await move(SUPPLY, "withdrawn")).toMatchObject({ message: expect.stringContaining("already moved on") });
    expect(await move(SUPPLY, "pending")).toBeNull();
    expect(await move(SUPPLY, "withdrawn")).toBeNull();
    expect(await rows("milestones", SUPPLY)).toMatchObject([{ status: "withdrawn", completed_on: null, report_id: null }]);
    const said = (await app.audit.listAudit({ transactionId: TX.horizon, size: 3 })).entries.map(inWords);
    expect(said).toEqual([
      { title: "Milestone withdrawn", changes: [] }, { title: "Milestone reopened", changes: [] },
      { title: "Milestone completed", changes: [{ label: "Completed", to: "20 Dec 2026" }] },
    ]);
  });

  it("are shown to both parties, read-only, with the report that confirms one", async () => {
    const { PartyTransaction } = await import("@/components/party/transaction");
    const { PartyOverview } = await import("@/components/party/overview");
    await publishVolume(db, 5, TX.horizon).then((report) => complete({ report }));
    await move("f0000000-0000-0000-0000-000000000014", "withdrawn");
    for (const [who, role] of [["investorA", "investor"], ["alpha", "investee"]] as const) {
      await signIn(who);
      const page = await text(PartyTransaction({ role, id: TX.alpha }));
      expect(page, who).toContain("Milestones 2 of 4 met, 1 overdue. The transaction runs from 1 Oct 2026 to 30 Jun 2027.");
      expect(page, who).toMatch(/Warehouse secured and first stock received Met Due 30 Nov 2026 ?\. Completed 27 Nov 2026 ?\. Confirmed by/);
      expect(page, who).toMatch(/All sesame procured Overdue Due 15 Dec 2026 80 MT of 100 MT verified/);
      expect(page, who).toMatch(/Withdrawn Half of the principal repaid, due 31 Mar 2027/);
      expect(page, who).toContain("Milestone withdrawn Half of the principal repaid");
      expect(page, who).not.toMatch(/Add milestone|Mark as completed|Reopen|Edit details/);
      expect(await text(PartyOverview({ role })), who).toMatch(/Milestones to watch.*1 overdue.*All sesame procured/);
    }
    await signIn("alpha");
    expect(await text(PartyOverview({ role: "investee" }))).not.toMatch(/Supply agreements|Export/);
  });
});

describe("investees", () => {
  const valid = { id: randomUUID(), name: "Delta Grains", sector: "Grain", location: "Jos, Plateau State", registration_number: "", contact_name: "Ngozi Eze", contact_email: "ngozi@delta.example" };
  const add = (fields: Record<string, string> = {}) => orRedirect(app.investees.createInvestee(null, formOf({ ...valid, ...fields })));
  const seen = { name: "Alpha Commodities", sector: "Agricultural commodities", location: "Kano, Kano State", registration_number: "RC 0000001", contact_name: "Amina Bello", contact_email: "operations@alpha.example" };
  const change = (fields: Record<string, string> = {}, opened = JSON.stringify(seen)) => orRedirect(app.investees.updateInvestee(null, formOf({ id: ORGS.alpha, ...seen, seen: opened, ...fields })));

  it("are added once, can then be given a transaction, and are listed", async () => {
    expect(await Promise.all([add(), add()])).toEqual(Array(2).fill({ redirectedTo: `/prudent/investees/${valid.id}` }));
    expect(await rows("organizations", valid.id)).toMatchObject([{ type: "investee", name: "Delta Grains", registration_number: null, contact_email: "ngozi@delta.example" }]);
    expect((await app.transactions.listParties()).investees.map((i) => i.name)).toContain("Delta Grains");
    const { default: List } = await import("@/app/prudent/investees/page");
    expect(await text(List())).toMatch(/Alpha Commodities Agricultural commodities Kano, Kano State Amina Bello 1 ₦80,000,000 .*Delta Grains Grain Jos, Plateau State Ngozi Eze 0 ₦0/);
  });
  it.each([
    [{ name: "" }, "name"], [{ name: "alpha commodities" }, "name"], [{ sector: "" }, "sector"], [{ location: "x".repeat(81) }, "location"], [{ contact_email: "not an email" }, "contact_email"],
  ] as [Record<string, string>, string][])("explain what is wrong with %j", async (fields, field) => {
    expect(Object.keys((await add(fields) as { errors: object }).errors)).toEqual([field]);
    expect(await rows("organizations", valid.id)).toEqual([]);
  });
  it("are edited over what was on screen, never over a colleague's change", async () => {
    expect(await change({ location: "Kaduna", contact_name: "" })).toEqual({ redirectedTo: `/prudent/investees/${ORGS.alpha}` });
    const [entry] = (await app.audit.listAudit({ size: 1 })).entries;
    expect(inWords(entry)).toMatchObject({ title: "Organisation profile changed", changes: expect.arrayContaining([{ label: "Location", from: "Kano, Kano State", to: "Kaduna" }]) });
    expect(await change({ sector: "Retail" })).toMatchObject({ outdated: true });
    expect(await change({ sector: "Retail" }, "{}")).toMatchObject({ message: expect.stringContaining("Reload the page") });
    expect(await rows("organizations", ORGS.alpha)).toMatchObject([{ sector: "Agricultural commodities", location: "Kaduna", contact_name: null }]);
  });
});

describe("editing a transaction", () => {
  const open = async (id: string) => {
    const t = (await app.transactions.getTransaction(id))!;
    return { investee: t.investee.id, investor: t.investor.id, commodity: t.commodity, capital: t.capitalDeployed, unit: t.unit, activity: t.activity, starts: t.startsOn, ends: t.endsOn };
  };
  const save = async (id: string, fields: Record<string, string>, seen?: object) =>
    orRedirect(app.transactions.updateDetails(null, formOf({ id, seen: JSON.stringify(seen ?? await open(id)), ...fields })));

  it("puts a mistake right while nothing rests on it, and says who it was moved to", async () => {
    expect(await save(TX.horizon, { investor: ORGS.investorB, capital: "55,000,000", ends: "2027-08-31" })).toEqual({ redirectedTo: `/prudent/transactions/${TX.horizon}` });
    expect(await open(TX.horizon)).toMatchObject({ investor: ORGS.investorB, capital: 55_000_000, ends: "2027-08-31", commodity: "Soybeans" });
    const [entry] = (await app.audit.listAudit({ transactionId: TX.horizon, size: 1 })).entries;
    expect(inWords(entry)).toMatchObject({ title: "Transaction details changed", changes: expect.arrayContaining([
      { label: "Investor", from: "Investor A", to: "Investor B" }, { label: "Ends", from: "31 Jul 2027", to: "31 Aug 2027" },
    ]) });
    await signIn("investorA");
    expect(await app.transactions.getTransaction(TX.horizon)).toBeNull();
  });
  it("keeps the parties, goods and capital once a report or repayment rests on them, but not the activity or dates", async () => {
    for (const fields of [{ investor: ORGS.investorB }, { commodity: "Maize" }, { capital: "1" }] as Record<string, string>[]) {
      expect(await save(TX.alpha, fields)).toMatchObject({ outdated: true, message: expect.stringContaining("now fixed") });
    }
    expect(await save(TX.alpha, { activity: "Sell the stock." })).toEqual({ redirectedTo: `/prudent/transactions/${TX.alpha}` });
    expect(await open(TX.alpha)).toMatchObject({ activity: "Sell the stock.", capital: 100_000_000, investor: ORGS.investorA });
  });
  it("explains what is wrong, and never saves over a newer change", async () => {
    const seen = await open(TX.horizon);
    for (const [fields, field] of [[{ ends: "2026-01-01" }, "ends"], [{ activity: "" }, "activity"], [{ capital: "0" }, "capital"], [{ capital: "40,000,000" }, "capital"], [{ investor: ORGS.alpha }, "investor"]] as [Record<string, string>, string][]) {
      expect(Object.keys((await save(TX.horizon, fields) as { errors: object }).errors), JSON.stringify(fields)).toEqual([field]);
    }
    await save(TX.horizon, { activity: "Changed by a colleague" });
    expect(await save(TX.horizon, { unit: "kg" }, seen)).toMatchObject({ outdated: true, message: expect.stringContaining("changed after you opened") });
    expect(await open(TX.horizon)).toMatchObject({ unit: "MT", activity: "Changed by a colleague" });
  });
});

describe("Prudent's new pages", () => {
  it("offer what can be done, and nothing that would be refused", async () => {
    const page = async (path: Promise<{ default: (props: never) => React.ReactElement }>, values: object) => text((await path).default(params(values)));
    const transaction = await page(import("@/app/prudent/transactions/[id]/page"), { id: TX.alpha });
    expect(transaction).toMatch(/Milestones 2 of 5 met, 1 overdue\..*Add milestone/);
    expect(transaction).toContain("Edit details");
    const fixed = await page(import("@/app/prudent/transactions/[id]/details/page"), { id: TX.alpha });
    expect(fixed).toContain("These are fixed, because a report has been published or a repayment recorded.");
    expect(await page(import("@/app/prudent/transactions/[id]/details/page"), { id: TX.horizon })).toContain("Changing this moves access to the new investor.");
    const completing = import("@/app/prudent/transactions/[id]/milestones/[milestone]/complete/page");
    expect(await page(completing, { id: TX.horizon, milestone: SUPPLY })).toContain("this transaction has none yet");
    await expect(page(completing, { id: TX.alpha, milestone: PROCURED })).rejects.toThrow("not found");
    await expect(page(completing, { id: TX.alpha, milestone: SUPPLY })).rejects.toThrow("not found");
    expect(await page(import("@/app/prudent/investees/[id]/page"), { id: ORGS.alpha })).toMatch(/Alpha Commodities.*RC 0000001/);
    await expect(page(import("@/app/prudent/investees/[id]/page"), { id: ORGS.investorA })).rejects.toThrow("not found");
  });
});
