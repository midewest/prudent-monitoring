import "next/dist/server/node-environment-baseline";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ORGS, SEEDED_REPORT, TestDb, TX, USERS } from "../../../supabase/tests/harness";
import { databaseUsers, dataApi } from "@/test/data-api";
import { startFakeSupabase } from "@/test/fake-supabase";
import { MAX_BYTES } from "../evidence/file-rules";
import type { ReportFormState } from "./actions";

/** The app's real queries, actions and file route, with the real Supabase client, over the project's real SQL. */
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({
  getAll: () => [...jar].map(([name, value]) => ({ name, value })),
  set: (name: string, value: string, options?: { maxAge?: number }) => { if (options?.maxAge === 0) jar.delete(name); else jar.set(name, value); },
}) }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw Object.assign(new Error("redirect"), { to }); } }));

let db: TestDb;
let supabase: Awaited<ReturnType<typeof startFakeSupabase>>;
let app: {
  data: typeof import("./data"); actions: typeof import("./actions"); evidence: typeof import("../evidence/actions");
  route: typeof import("../../app/evidence/[id]/route"); transactions: typeof import("../transactions/data"); auth: typeof import("../auth/actions");
};
beforeAll(async () => {
  db = await TestDb.create(true);
  supabase = await startFakeSupabase(databaseUsers, 0, await dataApi(db));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabase.url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "fake-publishable-key");
  app = {
    data: await import("./data"), actions: await import("./actions"), evidence: await import("../evidence/actions"),
    route: await import("../../app/evidence/[id]/route"), transactions: await import("../transactions/data"), auth: await import("../auth/actions"),
  };
});
afterAll(async () => { await supabase.close(); await db.close(); });
beforeEach(async () => { jar.clear(); await db.begin(); });
afterEach(() => { vi.unstubAllGlobals(); return db.rollback(); });

type Person = Exclude<keyof typeof USERS, "noProfile">;
const orRedirect = async <T>(work: Promise<T>) => work.catch((error) => {
  if (error instanceof Error && "to" in error) return { redirectedTo: String(error.to) };
  throw error;
});
const form = (fields: Record<string, string | File>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};
async function signIn(name: Person) {
  jar.clear();
  await orRedirect(app.auth.signIn(null, form({ email: `${name.toLowerCase()}@demo.test`, password: "offline-tests-only" })));
  expect(jar.size).toBeGreaterThan(0);
}
const as = async <T>(name: Person, work: () => Promise<T>) => { await signIn(name); return work(); };

const typed = { summary: "Second visit", findings: "Counted 40 MT.", volume: "40" };
const create = (fields: Record<string, string> = {}, previous: ReportFormState = null) =>
  orRedirect(app.actions.createReport(previous, form({ id: randomUUID(), transaction: TX.alpha, ...typed, ...fields })));
/** Prudent saves a draft through the app and is left signed in. */
async function draft(fields: Record<string, string> = {}) {
  await signIn("prudent");
  const id = randomUUID();
  expect(await create({ id, ...fields })).toEqual({ redirectedTo: `/prudent/reports/${id}` });
  return id;
}
const open = async (id: string) => (await app.data.getReport(id))!;
/** What the buttons on a report send: its id and the version on screen. */
const onScreen = async (id: string) => form({ id, version: (await open(id)).version });
const verify = async (id: string) => app.actions.verifyReport(null, await onScreen(id));
const publish = async (id: string) => app.actions.publishReport(null, await onScreen(id));
const stored = async (id: string) => (await db.as("postgres", "select * from public.monitoring_reports where id = $1", [id]))[0];
const audit = (entity: string) =>
  db.as<{ action: string; actor_id: string }>("prudent", "select action, actor_id from public.audit_log where entity_id = $1 order by created_at", [entity]);

describe("drafting", () => {
  it("saves what was typed as a draft, credited to the user and audited", async () => {
    const id = await draft({ volume: "1,040.5" });
    expect(await stored(id)).toMatchObject({
      transaction_id: TX.alpha, status: "draft", summary: "Second visit", findings: "Counted 40 MT.", reported_volume: "1040.500",
      created_by: USERS.prudent, verified_by: null, published_at: null,
    });
    expect(await audit(id)).toEqual([{ action: "monitoring_reports.created", actor_id: USERS.prudent }]);
  });
  it("keeps zero, which was measured, apart from blank, which was not", async () => {
    expect((await open(await draft({ volume: "0" }))).reportedVolume).toBe(0);
    expect((await open(await draft({ volume: " " }))).reportedVolume).toBeNull();
  });
  it("cannot be made to start further along, or be signed for someone else", async () => {
    const id = await draft({ status: "published", verified_by: USERS.prudent, published_at: "2026-01-01", created_by: USERS.investorA });
    expect(await stored(id)).toMatchObject({ status: "draft", verified_by: null, published_at: null, created_by: USERS.prudent });
  });
  it.each([["summary", ["", "  ", "x".repeat(501)]], ["findings", ["x".repeat(5001)]], ["volume", ["-1", "1,5", "abc", "1.2345"]]] as const)(
    "explains what is wrong with %s, keeps what was typed and saves nothing", async (field, bad) => {
      await signIn("prudent");
      const before = await db.as("postgres", "select count(*) from public.monitoring_reports");
      for (const value of bad) {
        const state = await create({ [field]: value }) as NonNullable<ReportFormState>;
        expect(state.values).toEqual({ ...typed, reason: "", [field]: value });
        expect(Object.keys(state.errors), value).toEqual([field]);
      }
      expect(await db.as("postgres", "select count(*) from public.monitoring_reports")).toEqual(before);
    });
  it("saves a double click once, but not a different report sent from an old form", async () => {
    await signIn("prudent");
    const id = randomUUID();
    expect(await Promise.all([create({ id }), create({ id })])).toEqual([{ redirectedTo: `/prudent/reports/${id}` }, { redirectedTo: `/prudent/reports/${id}` }]);
    expect(await create({ id, volume: "41" })).not.toEqual({ redirectedTo: `/prudent/reports/${id}` });
    expect(await app.data.listReports(TX.alpha)).toHaveLength(3); // the seeded one and these two
  });
});

describe("amending a published report", () => {
  const amend = (fields: Record<string, string> = {}) => create({ amends: SEEDED_REPORT, reason: "The log was misread", ...fields });
  const drafted = async (fields: Record<string, string> = {}) => { const id = randomUUID(); expect(await amend({ id, ...fields })).toEqual({ redirectedTo: `/prudent/reports/${id}` }); return id; };

  it("saves a draft that names the report and why, and links the two once it is published", async () => {
    await signIn("prudent");
    const id = await drafted({ volume: "92" });
    expect(await open(id)).toMatchObject({ status: "draft", amendsId: SEEDED_REPORT, amendmentReason: "The log was misread", reportedVolume: 92 });
    expect(await as("investorA", () => app.data.listReports(TX.alpha))).toMatchObject([{ id: SEEDED_REPORT }]);
    await signIn("prudent");
    expect([await verify(id), await publish(id)]).toEqual([null, null]);
    for (const who of ["investorA", "alpha"] as const) {
      const { correctedBy } = (await import("./amendments")).amendmentsOf({ id: SEEDED_REPORT, amendsId: null }, await as(who, () => app.data.listReports(TX.alpha)));
      expect(correctedBy, who).toMatchObject({ id, amendmentReason: "The log was misread" });
    }
    expect(await app.transactions.getTransaction(TX.alpha)).toMatchObject({ verifiedVolume: 92, verifiedReportId: id });
  });
  it("needs a reason, and a volume if the original stated one, when drafted and when edited", async () => {
    await signIn("prudent");
    for (const [field, value] of [["reason", " "], ["volume", ""]]) expect(Object.keys((await amend({ [field]: value }) as NonNullable<ReportFormState>).errors), field).toEqual([field]);
    const id = await drafted(), edit = async (fields: Record<string, string>) => orRedirect(app.actions.updateReport(null, form({ id, version: (await open(id)).version, ...typed, reason: "Clearer", ...fields })));
    for (const [field, value] of [["reason", ""], ["volume", ""]]) expect(await edit({ [field]: value }), field).toMatchObject({ errors: { [field]: expect.any(String) } });
    expect(await edit({ volume: "91" })).toEqual({ redirectedTo: `/prudent/reports/${id}` });
    expect(await open(id)).toMatchObject({ amendmentReason: "Clearer", reportedVolume: 91, amendsId: SEEDED_REPORT });
  });
  it("happens once: a second attempt is told where to look, and a double click saves one", async () => {
    await signIn("prudent");
    const id = randomUUID();
    expect(await Promise.all([amend({ id }), amend({ id })])).toEqual(Array(2).fill({ redirectedTo: `/prudent/reports/${id}` }));
    expect(await amend()).toMatchObject({ message: expect.stringContaining("already started an amendment") });
    expect(await app.data.listReports(TX.alpha)).toHaveLength(2);
  });
  it("is refused for a draft, a report on another transaction, or one that isn't there", async () => {
    const waiting = await draft();
    for (const fields of [{ amends: waiting }, { amends: randomUUID() }, { amends: "x" }, { transaction: TX.horizon }] as Record<string, string>[]) {
      expect(await amend(fields), JSON.stringify(fields)).toMatchObject({ message: expect.stringContaining("isn't a published report on this transaction") });
    }
    expect(await app.data.listReports(TX.alpha)).toHaveLength(2);
  });
  it("says why it can't be published if its volume was taken out behind the form's back", async () => {
    await signIn("prudent");
    const id = await drafted();
    await db.as("prudent", "update public.monitoring_reports set reported_volume = null where id = $1", [id]);
    await verify(id);
    expect(await publish(id)).toMatchObject({ message: expect.stringContaining("The report this amends stated a volume") });
    expect(await open(id)).toMatchObject({ status: "verified" });
  });
  it("is Prudent's alone to start", async () => {
    for (const who of ["investorA", "alpha"] as const) expect(await as(who, () => amend()), who).toEqual({ redirectedTo: expect.stringMatching(/^\/invest/) });
  });
});

describe("editing", () => {
  const save = async (id: string, version: string, fields = {}) =>
    orRedirect(app.actions.updateReport(null, form({ id, version, ...typed, ...fields })));

  it("changes a draft, and the change is audited", async () => {
    const id = await draft();
    expect(await save(id, (await open(id)).version, { volume: "42" })).toEqual({ redirectedTo: `/prudent/reports/${id}` });
    expect((await open(id)).reportedVolume).toBe(42);
    expect((await audit(id)).map((entry) => entry.action)).toEqual(["monitoring_reports.created", "monitoring_reports.updated"]);
  });
  it("never overwrites a change made since the form was opened", async () => {
    const id = await draft();
    const opened = (await open(id)).version;
    await save(id, opened, { volume: "50" });
    expect(await save(id, opened, { volume: "60" })).toMatchObject({ outdated: true, values: { volume: "60" } });
    expect((await open(id)).reportedVolume).toBe(50);
  });
  it("ties what was typed to the version it was typed against, so correcting a mistake can't overwrite either", async () => {
    const id = await draft();
    const opened = (await open(id)).version;
    const rejected = await save(id, opened, { volume: "4,0" });
    expect(rejected).toMatchObject({ version: opened, values: { volume: "4,0" }, errors: { volume: expect.any(String) } });
    await save(id, opened, { volume: "50" }); // a colleague, meanwhile
    expect(await save(id, (rejected as { version: string }).version, { volume: "40" })).toMatchObject({ version: opened, outdated: true });
    expect((await open(id)).reportedVolume).toBe(50);
  });
  it("cannot touch a verified or published report, even with its current version", async () => {
    const id = await draft();
    for (const step of [verify, publish]) {
      expect(await step(id)).toBeNull();
      expect(await save(id, (await open(id)).version, { volume: "99" })).toMatchObject({ outdated: true });
      expect((await open(id)).reportedVolume).toBe(40);
    }
  });
});

describe("the line between a draft and a verified figure", () => {
  /** Everything the app would show this person about Alpha. */
  const seenBy = (who: Person) => as(who, async () => ({
    transaction: await app.transactions.getTransaction(TX.alpha), reports: await app.data.listReports(TX.alpha),
  }));

  it("holds at every step until publication, then moves the figure and the report together", async () => {
    const before = await seenBy("investorA");
    expect(before.transaction).toMatchObject({ verifiedVolume: 80, verifiedReportId: SEEDED_REPORT });

    const id = await draft();
    const steps = { drafted: async () => null, verified: () => verify(id), reopened: async () => app.actions.reopenReport(null, await onScreen(id)), "verified again": () => verify(id) };
    for (const [name, step] of Object.entries(steps)) {
      expect(await as("prudent", step), name).toBeNull();
      expect(await seenBy("investorA"), name).toEqual(before);
      expect(await as("investorA", () => app.data.getReport(id)), name).toBeNull();
      expect(await as("alpha", () => app.data.getReport(id)), name).toBeNull();
    }

    expect(await as("prudent", () => publish(id))).toBeNull();
    const after = await seenBy("investorA");
    expect(after.transaction).toMatchObject({ verifiedVolume: 40, verifiedReportId: id, procurement: { status: "breach", shortfallPct: 60 } });
    expect(after.reports.map((r) => r.id)).toEqual([id, SEEDED_REPORT]);
    expect(await seenBy("alpha")).toEqual(after);
    expect(await seenBy("investorB")).toEqual({ transaction: null, reports: [] });
  });
  it("cannot be crossed without verification", async () => {
    const id = await draft();
    expect(await publish(id)).toMatchObject({ message: expect.stringContaining("isn't available") });
    expect(await stored(id)).toMatchObject({ status: "draft", published_at: null });
    expect((await app.transactions.getTransaction(TX.alpha))!.verifiedVolume).toBe(80);
  });
  it("cannot be crossed by a figure nobody reviewed", async () => {
    const id = await draft({ volume: "80" });
    const screen = await onScreen(id);
    await db.as("prudent", "update public.monitoring_reports set reported_volume = 800 where id = $1", [id]);
    expect(await app.actions.verifyReport(null, screen)).toMatchObject({ message: expect.stringContaining("changed after you opened it") });
    expect((await stored(id)).status).toBe("draft");
  });
  it("publishes once when clicked twice, and records who did each step", async () => {
    const id = await draft();
    await verify(id);
    const screen = await onScreen(id);
    const answers = await Promise.all([app.actions.publishReport(null, screen), app.actions.publishReport(null, screen)]);
    expect(answers.filter((answer) => answer === null)).toHaveLength(1);
    expect(await audit(id)).toEqual(["created", "verified", "published"].map((step) => ({ action: `monitoring_reports.${step}`, actor_id: USERS.prudent })));
    expect(await stored(id)).toMatchObject({ verified_by: USERS.prudent, published_by: USERS.prudent });
  });
  it("cannot be taken back once published", async () => {
    const id = await draft();
    await verify(id);
    await publish(id);
    expect(await app.actions.reopenReport(null, await onScreen(id))).toMatchObject({ message: expect.stringContaining("moved on") });
    expect((await stored(id)).status).toBe("published");
  });
  it("says so, and changes nothing, when Supabase fails", async () => {
    const id = await draft();
    await verify(id);
    const screen = await onScreen(id);
    const original = globalThis.fetch;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) =>
      String(args[0]).includes("/rpc/") ? new Response("{}", { status: 500 }) : original(...args));
    expect(await app.actions.publishReport(null, screen)).toMatchObject({ message: expect.stringContaining("couldn't confirm") });
    expect((await stored(id)).status).toBe("verified");
  });
});

const PDF = "%PDF-1.7\nweighbridge ticket";
const file = (content: BlobPart, name = "Weighbridge.pdf", type = "application/pdf") => new File([content], name, { type });
const upload = (report: string, sent: File) => app.evidence.uploadEvidence(null, form({ report, file: sent }));
const objects = async (report: string) =>
  (await db.as<{ name: string }>("postgres", "select name from storage.objects where name like $1 || '/%'", [report])).map((o) => o.name);

describe("adding evidence", () => {
  it("stores it under the report, at a path the user has no say in, and is audited", async () => {
    const id = await draft();
    expect(await upload(id, file(PDF, "../../other/Weigh\u202Ebridge <1>.exe"))).toBeNull();
    const [row] = await db.as<{ id: string }>("postgres", "select * from public.evidence_files where report_id = $1", [id]);
    expect(row).toMatchObject({ storage_path: `${id}/${row.id}.pdf`, file_type: "application/pdf", uploaded_by: USERS.prudent });
    expect((await open(id)).evidence).toMatchObject([{ id: row.id, name: ".. .. other Weigh bridge 1.pdf" }]);
    expect(await objects(id)).toEqual([`${id}/${row.id}.pdf`]);
    expect(await audit(row.id)).toEqual([{ action: "evidence_files.created", actor_id: USERS.prudent }]);
  });
  it("judges a file by its contents, not its name or claimed type, before it reaches Storage", async () => {
    const id = await draft();
    supabase.state.calls.length = 0;
    const bad: [File, RegExp][] = [
      [file("<script>alert(1)</script>"), /isn't a file we accept/],
      [file("<svg xmlns='http://www.w3.org/2000/svg'/>", "photo.png", "image/png"), /isn't a file we accept/],
      [file("MZ\x90"), /isn't a file we accept/],
      [file(""), /Choose a file/],
      [file(new Uint8Array(MAX_BYTES + 1)), /larger than 4 MB/],
    ];
    for (const [sent, message] of bad) expect((await upload(id, sent))?.message).toMatch(message);
    expect(await app.evidence.uploadEvidence(null, form({ report: id }))).toMatchObject({ message: expect.stringMatching(/Choose a file/) });
    expect(supabase.state.calls.filter((call) => call.includes("/storage/"))).toEqual([]);
  });
  it("accepts each allowed type, whatever the browser called it, and a file of exactly the limit", async () => {
    const id = await draft();
    const png = new Uint8Array(MAX_BYTES);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const sent of [file(png, "a.bin", ""), file(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "b", "text/html"), file("RIFF\0\0\0\0WEBPVP8 ", "c")]) {
      expect(await upload(id, sent)).toBeNull();
    }
    expect((await open(id)).evidence.map((e) => e.name).sort()).toEqual(["a.png", "b.jpg", "c.webp"]);
  });
  it("is refused by Storage itself when the app's checks are skipped", async () => {
    const id = await draft();
    const { createClient } = await import("../supabase/server");
    const bucket = (await createClient()).storage.from("evidence");
    const attempt = async (path: string, size: number, contentType: string) =>
      (await bucket.upload(path, new Uint8Array(size).buffer, { contentType })).error?.message;
    expect(await attempt(`${id}/a.html`, 10, "text/html")).toMatch(/mime/);
    expect(await attempt(`${id}/a.pdf`, MAX_BYTES + 1, "application/pdf")).toMatch(/maximum allowed size/);
    expect(await attempt(`${SEEDED_REPORT}/a.pdf`, 10, "application/pdf")).toMatch(/row-level security/);
    expect(await attempt(`${id}/a.pdf`, 10, "application/pdf")).toBeUndefined();
  });
  it("stops once the report is verified, and leaves no file behind", async () => {
    const id = await draft();
    await verify(id);
    expect(await upload(id, file(PDF))).toMatchObject({ message: expect.stringContaining("while the report is a draft") });
    expect(await objects(id)).toEqual([]);
  });
  it("cleans up the file if its record cannot be saved", async () => {
    const id = await draft();
    const original = globalThis.fetch;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) =>
      String(args[0]).includes("/rest/v1/evidence_files") ? new Response("{}", { status: 500 }) : original(...args));
    expect(await upload(id, file(PDF))).toMatchObject({ message: expect.stringContaining("try again") });
    expect(await objects(id)).toEqual([]);
  });
  it("can be undone on a draft only, removing the record and the file, and is audited", async () => {
    const id = await draft();
    await upload(id, file(PDF));
    const [{ id: evidence }] = (await open(id)).evidence;
    const remove = () => app.evidence.removeEvidence(null, form({ id: evidence }));
    await verify(id);
    expect(await remove()).toMatchObject({ message: expect.stringContaining("no longer a draft") });
    expect(await objects(id)).toHaveLength(1);
    await app.actions.reopenReport(null, await onScreen(id));
    expect(await remove()).toBeNull();
    expect([await objects(id), (await open(id)).evidence]).toEqual([[], []]);
    expect((await audit(evidence)).map((entry) => entry.action)).toEqual(["evidence_files.created", "evidence_files.deleted"]);
  });
});

describe("opening evidence", () => {
  const visit = async (id: string) => {
    const result = await orRedirect(app.route.GET(new Request(`http://app/evidence/${id}`), { params: Promise.resolve({ id }) }));
    return result instanceof Response ? result : result.redirectedTo;
  };
  const opens = async (id: string) => { const response = await visit(id); return response instanceof Response ? response.status : response; };
  const everyone = async (id: string) => {
    const answers: Record<string, unknown> = {};
    for (const who of ["prudent", "investorA", "alpha", "investorB"] as const) answers[who] = await as(who, () => opens(id));
    return answers;
  };
  const INTERNAL = { prudent: 200, investorA: 404, alpha: 404, investorB: 404 };
  const PUBLISHED = { prudent: 200, investorA: 200, alpha: 200, investorB: 404 };
  /** A draft with one file. */
  async function withEvidence() {
    const report = await draft();
    await upload(report, file(PDF, "Weighbridge (Kano) 100%.pdf"));
    return { report, id: (await open(report)).evidence[0].id };
  }
  const accesses = (id: string) => db.as<{ action: string; actor_id: string; metadata: unknown }>("prudent",
    "select action, actor_id, metadata from public.audit_log where entity_id = $1 and action ~ 'opened|refused' order by created_at", [id]);

  it("depends on the report and the transaction, not on knowing the address", async () => {
    const { report, id } = await withEvidence();
    expect(await everyone(id)).toEqual(INTERNAL);
    await as("prudent", () => verify(report));
    expect(await everyone(id)).toEqual(INTERNAL);
    await as("prudent", () => publish(report));
    expect(await everyone(id)).toEqual(PUBLISHED);

    // Knowing the storage path gets no further.
    const { createClient } = await import("../supabase/server");
    const path = (await objects(report))[0];
    const sign = async () => (await createClient()).storage.from("evidence").createSignedUrl(path, 60);
    expect((await as("investorB", sign)).error).not.toBeNull();
    expect((await as("investorA", sign)).error).toBeNull();
  });
  it("sends the file itself, to be saved and never cached, with no link to pass on", async () => {
    const { id } = await withEvidence();
    const response = await visit(id) as Response;
    expect([response.status, await response.text()]).toEqual([200, PDF]);
    expect(Object.fromEntries(response.headers)).toEqual({
      "content-type": "application/pdf", "content-disposition": "attachment; filename*=UTF-8''Weighbridge%20%28Kano%29%20100%25.pdf",
      "x-content-type-options": "nosniff", "cache-control": "private, no-store", "referrer-policy": "no-referrer",
    });
  });
  it("checks again on every visit, so access that has ended stops at once", async () => {
    const { report, id } = await withEvidence();
    await verify(report);
    await publish(report);
    await signIn("investorA");
    expect(await opens(id)).toBe(200);
    await db.as("postgres", "update public.profiles set org_id = $1 where id = $2", [ORGS.investorB, USERS.investorA]);
    expect(await opens(id)).toBe(404);
  });
  it("records who opened it, and who was refused, but not addresses that lead nowhere", async () => {
    const { report, id } = await withEvidence();
    await verify(report);
    await publish(report);
    await everyone(id);
    const metadata = { file_name: "Weighbridge (Kano) 100%.pdf", report_status: "published" };
    expect(await accesses(id)).toEqual([
      { action: "evidence_files.opened", actor_id: USERS.prudent, metadata }, { action: "evidence_files.opened", actor_id: USERS.investorA, metadata },
      { action: "evidence_files.opened", actor_id: USERS.alpha, metadata }, { action: "evidence_files.refused", actor_id: USERS.investorB, metadata },
    ]);
    const nowhere = randomUUID();
    expect([await opens(nowhere), await opens("../secret")]).toEqual([404, 404]);
    expect(await accesses(nowhere)).toEqual([]);
  });
  it.each([["the audit entry can't be saved", "/rpc/record_evidence_access"], ["Storage fails", "/object/sign/"]])("sends nothing if %s", async (_, path) => {
    const { id } = await withEvidence();
    const original = globalThis.fetch;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) =>
      String(args[0]).includes(path) ? new Response("{}", { status: 500 }) : original(...args));
    const response = await visit(id) as Response;
    expect([response.status, await response.text()]).toEqual([502, "We couldn't open this file. Please try again."]);
    expect(await accesses(id)).toEqual([]);
  });
  it("sends signed-out visitors to sign in", async () => {
    jar.clear();
    expect(await opens(randomUUID())).toBe("/login");
  });

  /**
   * Three rules each keep unpublished evidence from the investor and investee. With all three in place,
   * one could be lost without anything looking different. So each is tested alone, with the others
   * switched off, and then switched off itself to show that the test would notice.
   */
  describe("before publication, is stopped by each rule on its own:", () => {
    const LOOSEN = {
      "the evidence policy, which asks for a published report": `alter policy evidence_read on public.evidence_files using (public.auth_role() = 'prudent'
        or exists (select 1 from public.monitoring_reports r where r.id = report_id and public.can_see_tx(r.transaction_id)))`,
      "the report policy, which hides unpublished reports from that check": `alter policy reports_read on public.monitoring_reports using (
        public.auth_role() = 'prudent' or public.can_see_tx(transaction_id))`,
      "the final check, made as the access is recorded": `create or replace function public.record_evidence_access(p_evidence_id uuid)
        returns boolean language sql as 'select true'`,
    };
    it.each(Object.keys(LOOSEN) as (keyof typeof LOOSEN)[])("%s", async (rule) => {
      const { report, id } = await withEvidence();
      for (const [name, sql] of Object.entries(LOOSEN)) if (name !== rule) await db.as("postgres", sql);
      expect(await everyone(id), "draft").toEqual(INTERNAL);
      await as("prudent", () => verify(report));
      expect(await everyone(id), "verified").toEqual(INTERNAL);
      await db.as("postgres", LOOSEN[rule]);
      expect(await everyone(id), "with every rule off, the file gets out").toEqual(PUBLISHED);
    });
  });
});

describe("files left behind by a failed upload", () => {
  /** An upload whose record can't be saved and whose file can't be removed either. */
  async function orphan(report: string) {
    const original = globalThis.fetch;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) =>
      String(args[0]).includes("/rest/v1/evidence_files") || (args[1]?.method === "DELETE") ? new Response("{}", { status: 500 }) : original(...args));
    const before = await objects(report);
    expect(await upload(report, file(PDF))).toMatchObject({ message: expect.any(String) });
    vi.unstubAllGlobals();
    const [left] = (await objects(report)).filter((name) => !before.includes(name));
    expect(left).toBeDefined();
    return left;
  }
  const age = (path: string, by = "2 hours") => db.as("postgres", "update storage.objects set created_at = now() - $2::interval where name = $1", [path, by]);
  const cleaned = async () => (await db.as<{ files: string[] }>("prudent", "select metadata -> 'files' files from public.audit_log where action = 'evidence_files.cleaned_up'")).flatMap((entry) => entry.files);

  it("are cleared by the next upload, on any report, and the clean-up is audited", async () => {
    const [first, second, third] = [await draft(), await draft(), await draft()];
    const left = [await orphan(first), await orphan(second)];
    await verify(second);
    await publish(second);
    for (const path of left) await age(path);
    expect(await upload(third, file(PDF))).toBeNull();
    expect([await objects(first), await objects(second)]).toEqual([[], []]);
    expect(await objects(third)).toHaveLength(1);
    expect((await cleaned()).sort()).toEqual(left.sort());
  });
  it("are left alone while they might still be part of an upload in progress", async () => {
    const report = await draft();
    const left = await orphan(report);
    await age(left, "59 minutes");
    await upload(report, file(PDF));
    expect(await objects(report)).toContain(left);
    expect(await cleaned()).toEqual([]);
  });
  it("never include a file with a record, whatever its report's status or its age", async () => {
    const kept: string[] = [];
    for (const steps of [[], [verify], [verify, publish]]) {
      const report = await draft();
      await upload(report, file(PDF));
      for (const step of steps) expect(await step(report)).toBeNull();
      kept.push(...await objects(report));
    }
    for (const path of kept) await age(path, "1 year");
    const report = await draft();
    const left = await orphan(report);
    await age(left);
    await upload(report, file(PDF));
    const remaining = (await db.as<{ name: string }>("postgres", "select name from storage.objects")).map((o) => o.name);
    expect(remaining).toEqual(expect.arrayContaining(kept));
    expect(remaining).not.toContain(left);
    expect(await cleaned()).toEqual([left]);
    // Asking Storage to delete them directly, as Prudent, does nothing either.
    const { createClient } = await import("../supabase/server");
    expect((await (await createClient()).storage.from("evidence").remove(kept)).data).toEqual([]);
    expect((await db.as("postgres", "select 1 from storage.objects where name = any($1)", [kept]))).toHaveLength(3);
  });
  it("don't stop an upload from succeeding when they can't be cleared", async () => {
    const report = await draft();
    await age(await orphan(report));
    const original = globalThis.fetch;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) =>
      args[1]?.method === "DELETE" || String(args[0]).includes("orphaned") ? new Response("{}", { status: 500 }) : original(...args));
    expect(await upload(report, file(PDF))).toBeNull();
    expect((await open(report)).evidence).toHaveLength(1);
  });
});

describe("anyone but Prudent", () => {
  it.each([["investorA", "/investor"], ["alpha", "/investee"], [null, "/login"]] as const)("%s is refused every action before anything is touched", async (who, home) => {
    const id = await draft();
    await upload(id, file(PDF));
    const [{ id: evidence }] = (await open(id)).evidence;
    const screen = await onScreen(id);
    const before = await stored(id);
    if (who) await signIn(who); else jar.clear();
    supabase.state.calls.length = 0;
    const attempts = [
      create(), app.actions.updateReport(null, form({ ...typed, id, version: String(screen.get("version")) })),
      app.actions.verifyReport(null, screen), app.actions.publishReport(null, screen), app.actions.reopenReport(null, screen),
      upload(id, file(PDF)), app.evidence.removeEvidence(null, form({ id: evidence })),
    ];
    for (const attempt of attempts) expect(await orRedirect<unknown>(attempt)).toEqual({ redirectedTo: home });
    expect(supabase.state.calls.filter((call) => /reports|evidence|rpc/.test(call))).toEqual([]);
    expect(await stored(id)).toEqual(before);
  });
});
