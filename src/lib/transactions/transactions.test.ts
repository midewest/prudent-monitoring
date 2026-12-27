import "next/dist/server/node-environment-baseline";
import { readdirSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ORGS, publishVolume, repay, TestDb, TX, USERS } from "../../../supabase/tests/harness";
import { databaseUsers, dataApi } from "@/test/data-api";
import { startFakeSupabase } from "@/test/fake-supabase";
import { portfolioTotals } from "../calculations";
import type { NewTransactionState } from "./actions";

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
let app: { data: typeof import("./data"); actions: typeof import("./actions"); auth: typeof import("../auth/actions") };
beforeAll(async () => {
  db = await TestDb.create(true);
  supabase = await startFakeSupabase(databaseUsers, 0, await dataApi(db));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabase.url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "fake-publishable-key");
  app = { data: await import("./data"), actions: await import("./actions"), auth: await import("../auth/actions") };
});
afterAll(async () => { await supabase.close(); await db.close(); });
beforeEach(async () => { jar.clear(); supabase.state.down = false; await db.begin(); });
afterEach(() => { vi.unstubAllGlobals(); return db.rollback(); });

const orRedirect = async <T>(work: Promise<T>) => work.catch((error) => {
  if (error instanceof Error && "to" in error) return { redirectedTo: String(error.to) };
  throw error;
});
async function signIn(name: keyof typeof USERS) {
  jar.clear();
  const form = new FormData();
  form.set("email", `${name.toLowerCase()}@demo.test`);
  form.set("password", "offline-tests-only");
  await orRedirect(app.auth.signIn(null, form));
  expect(jar.size).toBeGreaterThan(0);
}

const valid = {
  id: randomUUID(), investee: ORGS.alpha, investor: ORGS.investorB, commodity: "Cashew",
  activity: "Buy cashew in Kogi and sell it for export.", starts: "2027-01-04", ends: "2027-08-31",
  capital: "25,000,000.50", expected: "1,200.5", unit: "MT", threshold: "12.5",
};
const create = (fields: Record<string, string> = {}, previous: NewTransactionState = null) => {
  const form = new FormData();
  for (const [name, value] of Object.entries({ ...valid, ...fields })) form.set(name, value);
  return orRedirect(app.actions.createTransaction(previous, form));
};
const saved = () => db.as("postgres", "select * from public.transactions where commodity = 'Cashew' order by created_at");
const detail = (id: string) => ({ redirectedTo: `/prudent/transactions/${id}` });

describe("the agreed prices", () => {
  const typed = { purchase: "950,000", selling: "1,400,000.50", costs: "0", priced: "2026-09-20", alert: "12.5" };
  const opened = { purchase_price: 940_000, selling_price: 1_350_000, other_costs: 60_000, priced_on: "2026-09-15", price_alert_pct: 10 };
  const save = (fields: Record<string, string> = {}, seen: unknown = opened, id: string = TX.alpha) => {
    const form = new FormData();
    for (const [name, value] of Object.entries({ id, seen: JSON.stringify(seen), ...typed, ...fields })) form.set(name, value);
    return orRedirect(app.actions.updatePrices(null, form));
  };
  it("are saved as typed, and audited in words", async () => {
    await signIn("prudent");
    expect(await save()).toEqual(detail(TX.alpha));
    expect(await app.data.getTransaction(TX.alpha)).toMatchObject({ prices: { purchase: 950_000, selling: 1_400_000.5, otherCosts: 0, pricedOn: "2026-09-20" }, priceAlertPct: 12.5 });
    const { listAudit } = await import("../audit/data"), { describe: inWords } = await import("../audit/describe");
    expect(inWords((await listAudit({ transactionId: TX.alpha, size: 1 })).entries[0])).toEqual({ title: "Agreed prices changed", changes: [
      { label: "Purchase price", from: "₦940,000 per MT", to: "₦950,000 per MT" }, { label: "Selling price", from: "₦1,350,000 per MT", to: "₦1,400,000.50 per MT" }, { label: "Other costs", from: "₦60,000 per MT", to: "₦0 per MT" },
      { label: "Agreed on", from: "15 Sept 2026", to: "20 Sept 2026" }, { label: "Price alert threshold", from: "10%", to: "12.5%" },
    ] });
  });
  it.each([["purchase", ["", "0", "-5", "abc", "1.234"]], ["selling", ["", "0"]], ["costs", ["", "-1"]], ["priced", ["", "soon", "2099-01-01"]], ["alert", ["", "101", "-1"]]])("explains what is wrong with %s, and saves nothing", async (field, bad) => {
    await signIn("prudent");
    for (const value of bad) expect(Object.keys((await save({ [field]: value }) as { errors: object }).errors), value).toEqual([field]);
    expect(await app.data.getTransaction(TX.alpha)).toMatchObject({ prices: { purchase: 940_000 } });
  });
  it("aren't saved over a colleague's change", async () => {
    await signIn("prudent");
    await save();
    expect(await save({ purchase: "1" })).toMatchObject({ outdated: true });
    for (const seen of [{ ...opened, purchase_price: null }, "x", {}]) expect(await save({ purchase: "1" }, seen)).toMatchObject({ message: expect.any(String) });
    expect(await app.data.getTransaction(TX.alpha)).toMatchObject({ prices: { purchase: 950_000 } });
  });
  it("can be recorded for a transaction that had none", async () => {
    await signIn("prudent");
    const id = randomUUID();
    await create({ id });
    expect((await app.data.getTransaction(id))?.prices).toBeNull();
    expect(await save({}, { purchase_price: null, selling_price: null, other_costs: null, priced_on: null, price_alert_pct: 10 }, id)).toEqual(detail(id));
    expect((await app.data.getTransaction(id))?.prices).toMatchObject({ purchase: 950_000 });
  });
  it("are Prudent's alone to change", async () => {
    for (const who of ["investorA", "alpha"] as const) {
      await signIn(who);
      expect(await save(), who).toEqual({ redirectedTo: expect.stringMatching(/^\/invest/) });
    }
  });
});

describe("portfolio figures", () => {
  it("come from the stored records and match the demo scenario", async () => {
    await signIn("prudent");
    const all = await app.data.listTransactions();
    expect(portfolioTotals(all)).toEqual({ deployed: 210_000_000, repaid: 30_000_000, outstanding: 180_000_000 });
    const owedTo = (name: string) => portfolioTotals(all.filter((t) => t.investor.name === name)).outstanding;
    expect([owedTo("Investor A"), owedTo("Investor B")]).toEqual([130_000_000, 50_000_000]);
    expect(all.find((t) => t.id === TX.alpha)).toMatchObject({
      investee: { name: "Alpha Commodities" }, outstanding: 80_000_000, expectedVolume: 100, verifiedVolume: 80,
      procurement: { status: "breach", shortfallPct: 20 },
    });
  });

  it("change when a repayment is recorded or a report is published, and not before", async () => {
    await signIn("prudent");
    await repay(db, "5000000.25");
    expect(await app.data.getTransaction(TX.alpha)).toMatchObject({ repaid: 25_000_000.25, outstanding: 74_999_999.75 });
    await db.as("prudent", "insert into public.monitoring_reports (transaction_id, reported_volume) values ($1, 40)", [TX.alpha]);
    expect(await app.data.getTransaction(TX.alpha)).toMatchObject({ verifiedVolume: 80 });
    await publishVolume(db, 95);
    expect(await app.data.getTransaction(TX.alpha)).toMatchObject({ verifiedVolume: 95, procurement: { status: "within", shortfallPct: 5 } });
  });

  it("are never shown from a partial list", async () => {
    await signIn("prudent");
    const original = globalThis.fetch;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) => {
      const reply = await original(...args);
      if (!String(args[0]).includes("/rest/v1/transactions")) return reply;
      return new Response(await reply.text(), { status: 200, headers: { ...Object.fromEntries(reply.headers), "content-range": "0-2/1001" } });
    });
    await expect(app.data.listTransactions()).rejects.toThrow("Loaded 3 of 1001");
    vi.unstubAllGlobals();
  });
});

describe("viewing a transaction", () => {
  it("is limited to its own parties, even when asked for by id", async () => {
    await signIn("investorA");
    expect(await app.data.getTransaction(TX.alpha)).toMatchObject({ id: TX.alpha });
    expect((await app.data.listTransactions()).map((t) => t.id).sort()).toEqual([TX.alpha, TX.horizon]);
    await signIn("investorB");
    expect(await app.data.getTransaction(TX.alpha)).toBeNull();
    expect((await app.data.listTransactions()).map((t) => t.id)).toEqual([TX.meridian]);
  });
  it("finds nothing for an unknown or malformed id", async () => {
    await signIn("prudent");
    expect(await app.data.getTransaction(randomUUID())).toBeNull();
    expect(await app.data.getTransaction("1 or 1=1")).toBeNull();
  });
});

describe("creating a transaction", () => {
  it("saves exactly what was typed, credits the signed-in user and is audited", async () => {
    await signIn("prudent");
    expect(await create()).toEqual(detail(valid.id));
    expect(await saved()).toMatchObject([{
      id: valid.id, investee_org_id: ORGS.alpha, investor_org_id: ORGS.investorB, commodity: "Cashew",
      commercial_activity: "Buy cashew in Kogi and sell it for export.",
      capital_deployed: "25000000.50", expected_volume: "1200.500", unit: "MT", deviation_threshold_pct: "12.50",
      currency: "NGN", created_by: USERS.prudent, actual_volume: null, verified_report_id: null,
    }]);
    expect(await db.as("prudent", "select action, actor_id, metadata->>'capital_deployed' as amount from public.audit_log where entity_id = $1", [valid.id]))
      .toEqual([{ action: "transactions.created", actor_id: USERS.prudent, amount: "25000000.50" }]);
  });

  it("assigns it: the chosen investor and investee gain it, and nobody else does", async () => {
    await signIn("prudent");
    await create();
    const seenBy = async (who: "investorA" | "investorB" | "alpha") =>
      (await db.as(who, "select 1 from public.transactions where id = $1", [valid.id])).length;
    expect([await seenBy("investorB"), await seenBy("alpha"), await seenBy("investorA")]).toEqual([1, 1, 0]);
    expect(portfolioTotals(await app.data.listTransactions()).outstanding).toBe(205_000_000.5);
  });

  it.each([["investorA", "/investor"], ["alpha", "/investee"], [null, "/login"]] as const)(
    "is refused for %s before anything reaches the table", async (who, sentTo) => {
      if (who) await signIn(who);
      supabase.state.calls.length = 0;
      expect(await create()).toEqual({ redirectedTo: sentTo });
      expect(supabase.state.calls.filter((c) => /transactions|organizations/.test(c))).toEqual([]);
      expect(await saved()).toEqual([]);
    });

  it("ignores fields the form does not have", async () => {
    await signIn("prudent");
    await create({ actual_volume: "9999", verified_report_id: randomUUID(), created_by: USERS.investorA, currency: "USD" });
    expect(await saved()).toMatchObject([{ actual_volume: null, verified_report_id: null, created_by: USERS.prudent, currency: "NGN" }]);
  });

  it("refuses an investor as the investee, the reverse, and an unknown organisation", async () => {
    await signIn("prudent");
    expect(await create({ investee: ORGS.investorA })).toMatchObject({ errors: { investee: "Choose the investee." } });
    expect(await create({ investor: ORGS.alpha })).toMatchObject({ errors: { investor: "Choose the investor." } });
    expect(await create({ investor: randomUUID() })).toMatchObject({ errors: { investor: "Choose the investor." } });
    expect(await saved()).toEqual([]);
  });

  it.each([
    ["capital", ["", "0", "0.00", "-5", "1,5", "1,00", "1.005", "abc", "1e9", "1000000000000", "Infinity"]],
    ["expected", ["0", "-1", "1.2345", "lots"]],
    ["threshold", ["", "-1", "100.01", "10.555"]],
    ["commodity", ["", "   ", "x".repeat(61)]],
    ["unit", ["", "x".repeat(13)]],
    ["activity", ["", "  ", "x".repeat(301)]],
    ["starts", ["", "2027-02-30", "31/01/2027", "0001-01-01"]],
    ["ends", ["", "2027-01-03", "tomorrow"]],
    ["investee", ["", "not-an-id"]],
    ["investor", [""]],
  ] as const)("explains what is wrong with %s, keeps what was typed and saves nothing", async (field, bad) => {
    await signIn("prudent");
    const { id, ...typedElsewhere } = valid;
    for (const typed of bad) {
      const state = await create({ [field]: typed });
      expect(state, `${field} = "${typed}"`).toMatchObject({ id, values: { ...typedElsewhere, [field]: typed } });
      expect(Object.keys((state as { errors: object }).errors), `${field} = "${typed}"`).toEqual([field]);
    }
    expect(await saved()).toEqual([]);
  });

  it("allows no expected volume, and a threshold of 0 or 100", async () => {
    await signIn("prudent");
    for (const fields of [{ expected: " " }, { threshold: "0" }, { threshold: "100" }] as Record<string, string>[]) {
      const id = randomUUID();
      expect(await create({ ...fields, id })).toEqual(detail(id));
    }
    expect((await saved()).map((t) => t.expected_volume)).toContain(null);
  });

  it("records a double click or a retry once", async () => {
    await signIn("prudent");
    expect(await Promise.all([create(), create()])).toEqual([detail(valid.id), detail(valid.id)]);
    expect(await create()).toEqual(detail(valid.id));
    expect(await saved()).toHaveLength(1);
  });

  it("does not lose a different transaction sent from an old form", async () => {
    await signIn("prudent");
    await create();
    const second = await create({ capital: "7,000,000" });
    expect(second).not.toEqual(detail(valid.id));
    expect((await saved()).map((t) => t.capital_deployed).sort()).toEqual(["25000000.50", "7000000.00"]);
  });

  it("keeps the form and says what to do when Supabase fails part-way", async () => {
    await signIn("prudent");
    const original = globalThis.fetch;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof fetch>) =>
      String(args[0]).includes("/rest/v1/transactions") ? new Response("{}", { status: 500 }) : original(...args));
    const failed = await create();
    vi.unstubAllGlobals();
    expect(failed).toMatchObject({ id: valid.id, message: expect.stringContaining("won't be created twice") });
    expect(await create({}, failed as NewTransactionState)).toEqual(detail(valid.id));
    expect(await saved()).toHaveLength(1);
  });
});

describe("every page and action", () => {
  it.each([["prudent", 16], ["investor", 3], ["investee", 3]])("in the %s area checks the role itself before reading anything", (role, atLeast) => {
    const pages = readdirSync(`src/app/${role}`, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith("page.tsx"));
    expect(pages.length).toBeGreaterThanOrEqual(atLeast);
    for (const file of pages) {
      const code = readFileSync(`src/app/${role}/${file}`, "utf8");
      const loaders = code.match(/async function \w+\([^]*?\) \{\n.*/g) ?? [];
      expect(loaders.length, file).toBeGreaterThan(0);
      const shell = code.match(/export default function [^]*?\n\}/)?.[0];
      expect(shell, `${file} shows something before the check`).not.toMatch(/<h1|<Link|<TextLink|<Button|<Party|<p\b/);
      for (const loader of loaders) expect(loader, file).toContain(`requireRole("${role}")`);
    }
  });
  it("that changes anything is for Prudent only, and checks that first", () => {
    const files = readdirSync("src/lib", { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll("\\", "/")).filter((file) => file.endsWith("actions.ts") && file !== "auth/actions.ts");
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const file of files) {
      const actions = readFileSync(`src/lib/${file}`, "utf8").match(/export async function [^]*?\{\n.*/g) ?? [];
      expect(actions.length, file).toBeGreaterThan(0);
      for (const action of actions) expect(action, file).toContain('await requireRole("prudent");');
    }
  });
});
