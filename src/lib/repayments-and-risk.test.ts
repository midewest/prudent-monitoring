import "next/dist/server/node-environment-baseline";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { draft, publishVolume, repay, SEEDED_REPORT, TestDb, TX, USERS, verify } from "../../supabase/tests/harness";
import { databaseUsers, dataApi } from "@/test/data-api";
import { startFakeSupabase } from "@/test/fake-supabase";
import { alertEffect } from "./alerts/effect";
import { procurement } from "./calculations";
import type { NewRecommendationState } from "./recommendations/actions";
import { NEXT, STATUSES } from "./recommendations/status";
import type { SeenTerms } from "./transactions/new-transaction";

/** The app's real queries and actions, with the real Supabase client, over the project's real SQL. */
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
  auth: typeof import("./auth/actions"); transactions: typeof import("./transactions/data"); terms: typeof import("./transactions/actions");
  repayments: typeof import("./repayments/actions"); alerts: typeof import("./alerts/data");
  recommendations: typeof import("./recommendations/data") & typeof import("./recommendations/actions");
};
beforeAll(async () => {
  db = await TestDb.create(true);
  supabase = await startFakeSupabase(databaseUsers, 0, await dataApi(db));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabase.url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "fake-publishable-key");
  app = {
    auth: await import("./auth/actions"), transactions: await import("./transactions/data"), terms: await import("./transactions/actions"),
    repayments: await import("./repayments/actions"), alerts: await import("./alerts/data"),
    recommendations: { ...await import("./recommendations/data"), ...await import("./recommendations/actions") },
  };
});
afterAll(async () => { await supabase.close(); await db.close(); });
beforeEach(async () => { await db.begin(); await signIn("prudent"); });
afterEach(() => { vi.unstubAllGlobals(); return db.rollback(); });

const orRedirect = async <T>(work: Promise<T>) => work.catch((error) => {
  if (error instanceof Error && "to" in error) return { redirectedTo: String(error.to) };
  throw error;
});
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};
async function signIn(name: Exclude<keyof typeof USERS, "noProfile">) {
  jar.clear();
  await orRedirect(app.auth.signIn(null, form({ email: `${name.toLowerCase()}@demo.test`, password: "offline-tests-only" })));
  expect(jar.size).toBeGreaterThan(0);
}
const alpha = async () => (await app.transactions.getTransaction(TX.alpha))!;
const toAlpha = { redirectedTo: `/prudent/transactions/${TX.alpha}` };
const audited = (like: string) => db.as<{ action: string; actor_id: string }>("prudent",
  "select action, actor_id from public.audit_log where action like $1 and actor_id is not null order by created_at", [like]);
/** Loses the answer to one kind of request after the server has acted on it. */
const loseAnswerTo = (path: string) => {
  const original = globalThis.fetch;
  vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => {
    const reply = await original(...args);
    return String(args[0]).includes(path) ? new Response("{}", { status: 502 }) : reply;
  });
};

describe("recording a repayment", () => {
  /** What the form sends, from a page that showed ₦80m outstanding. */
  const record = (fields: Record<string, string> = {}) => orRedirect(app.repayments.recordRepayment(null,
    form({ id: randomUUID(), transaction: TX.alpha, outstanding: "80000000", amount: "5,000,000.25", ...fields })));

  it("saves the exact amount, updates exposure and history, and is audited", async () => {
    expect(await record()).toEqual(toAlpha);
    expect(await alpha()).toMatchObject({ repaid: 25_000_000.25, outstanding: 74_999_999.75 });
    expect((await alpha()).repayments.map((r) => [r.amount, r.recordedBy !== undefined])).toEqual([[20_000_000, true], [5_000_000.25, true]]);
    expect(await audited("repayments.%")).toEqual([{ action: "repayments.created", actor_id: USERS.prudent }]);
  });
  it("leaves the procurement alert exactly as it was", async () => {
    const before = await app.alerts.listAlerts({ transactionId: TX.alpha });
    await record({ amount: "80,000,000" });
    expect((await alpha()).outstanding).toBe(0);
    expect(await app.alerts.listAlerts({ transactionId: TX.alpha })).toEqual(before);
  });
  it.each(["", "0", "0.00", "-5", "80,000,000.01", "1.005", "abc", "1e6", "1,5", "NaN", "Infinity"])("refuses %j, keeps what was typed and sends nothing", async (amount) => {
    supabase.state.calls.length = 0;
    expect(await record({ amount })).toMatchObject({ amount, error: expect.any(String) });
    expect(supabase.state.calls.filter((call) => call.includes("record_repayment"))).toEqual([]);
    expect((await alpha()).outstanding).toBe(80_000_000);
  });
  it("records a double click once", async () => {
    const id = randomUUID();
    expect(await Promise.all([record({ id }), record({ id })])).toEqual([toAlpha, toAlpha]);
    expect((await alpha()).repayments).toHaveLength(2);
  });
  it("records once when the answer is lost and the form is sent again", async () => {
    loseAnswerTo("/rpc/record_repayment");
    const failed = await record() as { id: string; outstanding: string; amount: string };
    vi.unstubAllGlobals();
    expect(failed).toMatchObject({ message: expect.stringContaining("won't be recorded twice"), outstanding: "80000000" });
    expect(await record({ id: failed.id, outstanding: failed.outstanding, amount: failed.amount })).toEqual(toAlpha);
    expect((await alpha()).outstanding).toBe(74_999_999.75);
  });
  it("does not record a second amount from a form whose first attempt went through", async () => {
    const id = randomUUID();
    await record({ id });
    expect(await record({ id, amount: "6,000,000" })).toMatchObject({ closed: true, message: expect.stringContaining("earlier attempt went through") });
    expect((await alpha()).repayments).toHaveLength(2);
  });
  it("records nothing when a colleague has just recorded one, so the same money isn't entered twice", async () => {
    await repay(db, 5_000_000);
    expect(await record({ amount: "5,000,000" })).toMatchObject({ closed: true, message: expect.stringContaining("Someone else may have recorded") });
    expect((await alpha()).outstanding).toBe(75_000_000);
    // Having seen the new balance, a second genuine repayment of the same amount goes through.
    expect(await record({ amount: "5,000,000", outstanding: "75000000" })).toEqual(toAlpha);
    expect((await alpha()).outstanding).toBe(70_000_000);
  });
  it("cannot be talked past the limit by editing the form", async () => {
    expect(await record({ outstanding: "999999999", amount: "90,000,000" })).toMatchObject({ closed: true });
    for (const broken of ["id", "transaction", "outstanding"]) expect(await record({ [broken]: "" }), broken).toMatchObject({ closed: true });
    expect((await alpha()).outstanding).toBe(80_000_000);
  });
});

describe("reversing a repayment", () => {
  /** What the form sends for the repayment on screen. */
  const undo = (repayment: string, fields: Record<string, string> = {}) => orRedirect(app.repayments.reverseRepayment(null,
    form({ id: randomUUID(), transaction: TX.alpha, repayment, reason: "Entered twice", ...fields })));
  const recorded = () => repay(db, "5000000.25");

  it("restores exposure, keeps both entries, says who and why, and is audited", async () => {
    const id = await recorded();
    expect(await undo(id, { reason: "  Entered twice\r\nby two people  " })).toEqual(toAlpha);
    const { repaid, outstanding, repayments } = await alpha();
    expect([repaid, outstanding]).toEqual([20_000_000, 80_000_000]);
    expect(repayments.map((entry) => [entry.amount, entry.reversed, entry.reverses])).toEqual([
      [20_000_000, false, null], [5_000_000.25, true, null], [-5_000_000.25, false, { id, reason: "Entered twice\nby two people" }],
    ]);
    expect((await audited("repayments.%")).map((entry) => entry.action)).toEqual(["repayments.created", "repayments.reversed"]);
  });
  it("shows the people on the transaction the same figures and the reason, and nobody else", async () => {
    const id = await recorded();
    await undo(id);
    for (const who of ["investorA", "alpha"] as const) {
      await signIn(who);
      expect(await alpha(), who).toMatchObject({ outstanding: 80_000_000, repayments: [{}, { reversed: true }, { reverses: { reason: "Entered twice" } }] });
    }
    await signIn("investorB");
    expect(await app.transactions.getTransaction(TX.alpha)).toBeNull();
  });
  it("happens once for a double click, a lost answer or a colleague doing the same", async () => {
    const id = await recorded();
    const key = randomUUID();
    loseAnswerTo("/rpc/reverse_repayment");
    expect(await undo(id, { id: key })).toMatchObject({ id: key, reason: "Entered twice", message: expect.stringContaining("won't be reversed twice") });
    vi.unstubAllGlobals();
    expect(await Promise.all([undo(id, { id: key }), undo(id, { id: key })])).toEqual([toAlpha, toAlpha]);
    expect(await undo(id)).toMatchObject({ closed: true, message: expect.stringContaining("already been reversed") });
    expect(await alpha()).toMatchObject({ outstanding: 80_000_000, repayments: { length: 3 } });
  });
  it("needs a reason, keeps what was typed and sends nothing without one", async () => {
    const id = await recorded();
    supabase.state.calls.length = 0;
    for (const reason of ["", " \r\n ", "x".repeat(501)]) expect(await undo(id, { reason })).toMatchObject({ reason: reason.trim(), error: expect.any(String) });
    for (const broken of ["id", "transaction", "repayment"]) expect(await undo(id, { [broken]: "" }), broken).toMatchObject({ closed: true });
    expect(supabase.state.calls.filter((call) => call.includes("/rpc/"))).toEqual([]);
  });
  it("cannot reverse a reversal, or a repayment that doesn't exist", async () => {
    const id = await recorded();
    await undo(id);
    const reversal = (await alpha()).repayments.at(-1)!.id;
    for (const target of [reversal, randomUUID()]) expect(await undo(target)).toMatchObject({ closed: true, message: expect.stringContaining("can't be reversed") });
    expect((await alpha()).outstanding).toBe(80_000_000);
  });
  it("leaves the procurement alert exactly as it was", async () => {
    const before = await app.alerts.listAlerts({ transactionId: TX.alpha });
    await undo(await recorded());
    expect(await app.alerts.listAlerts({ transactionId: TX.alpha })).toEqual(before);
  });
});

describe("monitoring terms and the alert", () => {
  const seen: SeenTerms = { expected_volume: 100, deviation_threshold_pct: 10, actual_volume: 80 };
  const save = (fields: Record<string, string>, from = seen) =>
    orRedirect(app.terms.updateTerms(null, form({ id: TX.alpha, seen: JSON.stringify(from), expected: "100", threshold: "10", ...fields })));
  const alerts = () => app.alerts.listAlerts({ transactionId: TX.alpha });

  it("shows investors the figures behind the alert, but only for their own transactions", async () => {
    const shown = { open: true, expectedVolume: 100, verifiedVolume: 80, unit: "MT", shortfallPct: 20, thresholdPct: 10, reportId: SEEDED_REPORT };
    for (const [who, count] of [["prudent", 1], ["investorA", 1], ["alpha", 1], ["investorB", 0]] as const) {
      await signIn(who);
      expect(await app.alerts.listAlerts("open"), who).toMatchObject(count ? [shown] : []);
      expect(await alerts(), who).toHaveLength(count);
    }
  });
  it("closes, reopens and refreshes the alert as the terms change, and is audited", async () => {
    expect(await save({ threshold: "25" })).toEqual(toAlpha);
    expect(await alerts()).toMatchObject([{ open: false, closed: { why: expect.stringContaining("threshold was changed from 10% to 25%") } }]);
    expect(await save({ threshold: "15" }, { ...seen, deviation_threshold_pct: 25 })).toEqual(toAlpha);
    expect(await save({ threshold: "15", expected: "160" }, { ...seen, deviation_threshold_pct: 15 })).toEqual(toAlpha);
    expect((await alerts()).filter((alert) => alert.open)).toMatchObject([{ shortfallPct: 50, thresholdPct: 15 }]);
    expect((await audited("risk_alerts.%")).map((entry) => entry.action)).toEqual(["risk_alerts.mitigated", "risk_alerts.created", "risk_alerts.updated"]);
    expect((await alpha()).outstanding).toBe(80_000_000);
  });
  it("saves nothing over terms, or a verified volume, that changed after the page was opened", async () => {
    for (const from of [{ ...seen, deviation_threshold_pct: 12 }, { ...seen, expected_volume: null }, { ...seen, actual_volume: 95 }, { ...seen, actual_volume: null }]) {
      expect(await save({ threshold: "50" }, from)).toMatchObject({ outdated: true, seen: from });
    }
    expect((await alpha()).thresholdPct).toBe(10);
  });
  it("works before anything is set or measured", async () => {
    await db.as("postgres", "update public.transactions set expected_volume = null where id = $1", [TX.meridian]);
    const [{ d, a }] = await db.as<{ d: number; a: number | null }>("prudent", "select deviation_threshold_pct::float8 d, actual_volume::float8 a from public.transactions where id = $1", [TX.meridian]);
    expect(await save({ id: TX.meridian, expected: "50" }, { expected_volume: null, deviation_threshold_pct: d, actual_volume: a }))
      .toEqual({ redirectedTo: `/prudent/transactions/${TX.meridian}` });
    expect((await app.transactions.getTransaction(TX.meridian))!.expectedVolume).toBe(50);
  });
  it("explains what is wrong, including removing the target under an open alert", async () => {
    expect(await save({ expected: "" })).toMatchObject({ errors: { expected: expect.stringContaining("while a risk alert is open") } });
    expect(await save({ expected: "0", threshold: "101" })).toMatchObject({ errors: { expected: expect.any(String), threshold: expect.any(String) } });
    expect(await save({ threshold: "20" }, {} as SeenTerms)).toMatchObject({ message: expect.stringContaining("Reload") });
    expect(await alpha()).toMatchObject({ expectedVolume: 100, thresholdPct: 10 });
  });
  it("says beforehand exactly what will happen to the alert", async () => {
    for (const [expected, actual, threshold] of [[100, 80, 25], [100, 80, 15], [100, 95, 10], [100, 60, 10], [200, 190, 10]] as const) {
      const before = await alpha();
      const promised = alertEffect(before.procurement, procurement(expected, actual, threshold));
      const wasOpen = (await alerts()).some((alert) => alert.open);
      await db.as("prudent", "update public.transactions set expected_volume = $2, deviation_threshold_pct = $3 where id = $1", [TX.alpha, expected, threshold]);
      await publishVolume(db, actual);
      const isOpen = (await alerts()).some((alert) => alert.open);
      const words = isOpen ? (wasOpen ? "will be updated" : "will be raised") : wasOpen ? "will close" : null;
      if (words) expect(promised).toContain(words); else expect(promised).toBeNull();
    }
  });
});

describe("recommendations", () => {
  const add = (fields: Record<string, string> = {}, previous: NewRecommendationState = null) => app.recommendations.addRecommendation(previous,
    form({ id: randomUUID(), transaction: TX.alpha, report: SEEDED_REPORT, text: "Procure the remaining 20 MT.", ...fields }));
  const list = () => app.recommendations.listRecommendations({ transaction_id: TX.alpha });
  const move = (id: string, from: string, to: string) => app.recommendations.moveRecommendation(null, form({ id, from, to }));

  it("is linked to its report, and reaches only the people on the transaction", async () => {
    expect(await add()).toBeNull();
    for (const [who, count] of [["prudent", 1], ["investorA", 1], ["alpha", 1], ["investorB", 0]] as const) {
      await signIn(who);
      expect(await list(), who).toMatchObject(count ? [{ text: "Procure the remaining 20 MT.", status: "open", report: { id: SEEDED_REPORT }, moved: null }] : []);
      expect(await app.recommendations.listRecommendations({ report_id: SEEDED_REPORT }), who).toHaveLength(count);
    }
  });
  it("cannot follow from a report investors can't see yet, or one on another transaction", async () => {
    const id = await draft(db, 40);
    await verify(db, id);
    expect(await add({ report: id })).toMatchObject({ message: expect.stringContaining("published report") });
    expect(await add({ transaction: TX.meridian })).toMatchObject({ message: expect.any(String) });
    expect(await list()).toEqual([]);
  });
  it("is added once by a double click or a retry, and a different one is not lost", async () => {
    const id = randomUUID();
    expect(await Promise.all([add({ id }), add({ id })])).toEqual([null, null]);
    expect(await list()).toHaveLength(1);
    expect(await add({ id, text: "Visit again in a week." })).toBeNull();
    expect((await list()).map((r) => r.text).sort()).toEqual(["Procure the remaining 20 MT.", "Visit again in a week."]);
  });
  it("needs some text, and keeps what was typed", async () => {
    expect(await add({ text: "  \r\n " })).toMatchObject({ error: expect.any(String) });
    expect(await add({ text: "x".repeat(1001) })).toMatchObject({ text: "x".repeat(1001), error: expect.any(String) });
    expect(await list()).toEqual([]);
  });
  it("offers exactly the steps the database allows, and is audited", async () => {
    for (const from of STATUSES) for (const to of STATUSES) {
      if (from === to) continue;
      const id = randomUUID();
      await add({ id });
      const status = async () => (await list()).find((r) => r.id === id)!.status;
      for (const step of ({ open: [], in_progress: ["in_progress"], done: ["in_progress", "done"], withdrawn: ["withdrawn"] } as const)[from]) {
        await db.as("prudent", "update public.recommendations set status = $2 where id = $1", [id, step]);
      }
      const answer = await move(id, from, to);
      expect(answer === null, `${from} to ${to}`).toBe(NEXT[from].includes(to));
      expect(await status()).toBe(answer === null ? to : from);
      if (answer === null) expect((await audited("recommendations.%")).at(-1)).toEqual({ action: `recommendations.${to}`, actor_id: USERS.prudent });
    }
  });
  it("does not move one a colleague has already moved", async () => {
    await add();
    const [{ id }] = await list();
    expect(await move(id, "open", "in_progress")).toBeNull();
    // A step the database would allow from "in progress", but this person was still looking at "open".
    expect(await move(id, "open", "withdrawn")).toMatchObject({ message: expect.stringContaining("already moved on") });
    expect((await list())[0]).toMatchObject({ status: "in_progress", moved: { at: expect.any(String) } });
  });
});

describe("anyone but Prudent", () => {
  it.each([["investorA", "/investor"], ["alpha", "/investee"], [null, "/login"]] as const)("%s is refused every action before anything is touched", async (who, home) => {
    await app.recommendations.addRecommendation(null, form({ id: randomUUID(), transaction: TX.alpha, report: SEEDED_REPORT, text: "x" }));
    const [{ id }] = await app.recommendations.listRecommendations({ transaction_id: TX.alpha });
    if (who) await signIn(who); else jar.clear();
    supabase.state.calls.length = 0;
    const attempts = [
      app.repayments.recordRepayment(null, form({ id: randomUUID(), transaction: TX.alpha, outstanding: "80000000", amount: "1" })),
      app.repayments.reverseRepayment(null, form({ id: randomUUID(), transaction: TX.alpha, repayment: "b0000000-0000-0000-0000-000000000001", reason: "x" })),
      app.terms.updateTerms(null, form({ id: TX.alpha, seen: JSON.stringify({ expected_volume: 100, deviation_threshold_pct: 10, actual_volume: 80 }), expected: "100", threshold: "90" })),
      app.recommendations.addRecommendation(null, form({ id: randomUUID(), transaction: TX.alpha, report: SEEDED_REPORT, text: "y" })),
      app.recommendations.moveRecommendation(null, form({ id, from: "open", to: "withdrawn" })),
    ];
    for (const attempt of attempts) expect(await orRedirect<unknown>(attempt)).toEqual({ redirectedTo: home });
    expect(supabase.state.calls.filter((call) => /rpc|recommendations|\/transactions/.test(call))).toEqual([]);
  });
});
