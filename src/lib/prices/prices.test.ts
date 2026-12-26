import "next/dist/server/node-environment-baseline";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TestDb, TX, USERS } from "../../../supabase/tests/harness";
import { databaseUsers, dataApi, SERVICE_KEY } from "@/test/data-api";
import { startFakeSupabase } from "@/test/fake-supabase";
import { markup, words } from "@/test/render";

/** The app's real actions and pages, with the real Supabase clients, over the project's real SQL. Only Eurostat is replaced. */
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({
  getAll: () => [...jar].map(([name, value]) => ({ name, value })),
  set: (name: string, value: string, options?: { maxAge?: number }) => { if (options?.maxAge === 0) jar.delete(name); else jar.set(name, value); },
}) }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  redirect: (to: string) => { throw Object.assign(new Error("redirect"), { to }); },
  notFound: () => { throw new Error("not found"); },
}));

const REAL = readFileSync("src/test/fixtures/eurostat-2026-12-16.json", "utf8");
/** The published value and weight of sesame in October 2026, as they appear in the answer. */
const OCTOBER = "1404935";
const revised = (value: number, updated = "2027-01-18T11:00:00+0100") => REAL.replace(`:${OCTOBER},`, `:${value},`).replace("2026-12-16T11:00:00+0100", updated);

let db: TestDb;
let supabase: Awaited<ReturnType<typeof startFakeSupabase>>;
let app: {
  auth: typeof import("../auth/actions"); prices: typeof import("./actions"); data: typeof import("./data"); audit: typeof import("../audit/data");
  describe: typeof import("../audit/describe").describe; party: typeof import("@/components/party/transaction"); panel: typeof import("@/components/market-reference");
  page: { Prices: () => Promise<React.ReactElement> };
};
/** What Eurostat answers next, and how often it was asked. */
let eurostat: { answer: () => Response | Promise<Response>; asked: string[] };
const network = globalThis.fetch;
const logged: string[] = [];

beforeAll(async () => {
  db = await TestDb.create(true);
  supabase = await startFakeSupabase(databaseUsers, 0, await dataApi(db));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", supabase.url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "fake-publishable-key");
  vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(supabase.url)) return network(input, init);
    if (new URL(url).host !== "ec.europa.eu") throw new Error(`Unexpected request to ${url}`);
    eurostat.asked.push(url);
    return Promise.resolve(eurostat.answer());
  });
  const page = await import("@/app/prudent/prices/page");
  // The page is a shell around one async part, as every page here is.
  const Prices = (page.default().props as { children: { type: () => Promise<React.ReactElement> } }).children.type;
  app = {
    auth: await import("../auth/actions"), prices: await import("./actions"), data: await import("./data"), audit: await import("../audit/data"),
    describe: (await import("../audit/describe")).describe, party: await import("@/components/party/transaction"), panel: await import("@/components/market-reference"), page: { Prices },
  };
});
afterAll(async () => { vi.unstubAllGlobals(); await supabase.close(); await db.close(); });
beforeEach(async () => {
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_KEY);
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T12:00:00Z") });
  eurostat = { answer: () => new Response(REAL), asked: [] };
  logged.length = 0;
  for (const level of ["log", "info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((...args) => { logged.push(args.map(String).join(" ")); });
  await db.begin();
  await db.as("postgres", "update public.profiles set full_name = 'Prudence Staff' where id = $1", [USERS.prudent]);
  await signIn("prudent");
});
afterEach(async () => { await db.rollback(); vi.restoreAllMocks(); vi.useRealTimers(); });

type Person = Exclude<keyof typeof USERS, "noProfile">;
async function signIn(name: Person) {
  jar.clear();
  const form = new FormData();
  form.set("email", `${name.toLowerCase()}@demo.test`);
  form.set("password", "offline-tests-only");
  await app.auth.signIn(null, form).catch((error) => { if (!("to" in error)) throw error; });
  expect(jar.size).toBeGreaterThan(0);
}
const text = async (page: Promise<React.ReactElement>) => (await words(page)).replace(/ ([.,])/g, "$1");
const panel = (commodity: string) => text(app.panel.MarketReferencePanel({ commodity }));
const stored = () => db.as<{ commodity: string; price: string; m: string }>("postgres", "select commodity, price, to_char(observed_at at time zone 'UTC', 'YYYY-MM') m from public.commodity_prices where not is_simulated order by observed_at desc, published_at desc, series_code");
const attempts = () => db.as<{ actor_id: string; actor_role: string; action: string; metadata: Record<string, unknown> }>("prudent", "select actor_id, actor_role, action, metadata from public.audit_log where entity_type = 'commodity_prices' order by created_at, id");
/** The database's clock follows the one set here, so time has to pass between one action and the next. */
const later = () => { vi.setSystemTime(Date.now() + 1_000); };
const update = () => { later(); return app.prices.updatePrices(); };
const decide = (id: string, decision: string, { from = "", reason = "Confirmed with customs data" } = {}) => {
  const form = new FormData();
  for (const [name, value] of Object.entries({ id, from, decision, reason })) form.set(name, value);
  later();
  return app.prices.reviewPrice(null, form);
};

const withdraw = (id: string, to = "withdrawn", { reason = "Being checked with the exporter", ...more }: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [name, value] of Object.entries({ id, to, reason, ...more })) form.set(name, value);
  later();
  return app.prices.withdrawPrice(null, form);
};

describe("an update", () => {
  it("saves Eurostat's figures and records who asked", async () => {
    expect(await update()).toEqual({ tone: "done", message: "102 figures saved. 5 flagged as an unusual change." });
    expect((await stored()).slice(0, 3).map((row) => [row.commodity, row.price, row.m]).toSorted()).toEqual([
      ["Lithium", "16540.0393", "2026-10"], ["Sesame", "1168.1324", "2026-10"], ["Soybeans", "476.3534", "2026-10"],
    ]);
    expect(await attempts()).toMatchObject([{ actor_id: USERS.prudent, actor_role: "authenticated", action: "commodity_prices.updated", metadata: { executed_as: "service_role" } }]);
    expect((await app.audit.listAudit({ kind: "commodity_prices" })).entries.map((entry) => `${entry.actor}: ${app.describe(entry).title}`)).toEqual(["Prudence Staff: Market references updated"]);
  });
  it("sends nothing it was given: the server makes the one fixed request", async () => {
    const act = app.prices.updatePrices as unknown as (...args: unknown[]) => ReturnType<typeof app.prices.updatePrices>;
    const form = new FormData();
    form.set("price", "1"); form.set("url", "https://example.test/");
    await act(null, form);
    expect(eurostat.asked).toEqual([(await import("./eurostat")).REQUEST_URL]);
    expect((await stored()).some((row) => Number(row.price) === 1)).toBe(false);
  });
  it("adds nothing the second time", async () => {
    await update();
    expect(await update()).toEqual({ tone: "done", message: "Already up to date with Eurostat." });
    expect(await stored()).toHaveLength(102);
    expect(await attempts()).toHaveLength(2);
  });
  it("keeps a revised figure beside the old one, and shows the new one", async () => {
    await update();
    eurostat.answer = () => new Response(revised(1_500_000));
    expect(await update()).toEqual({ tone: "done", message: "1 figure saved." });
    expect((await stored()).filter((row) => row.commodity === "Sesame" && row.m === "2026-10").map((row) => row.price)).toEqual(["1247.1741", "1168.1324"]);
    expect(await panel("Sesame")).toContain("€1,247.17 per tonne");
    const page = await text(app.page.Prices());
    expect(page).toContain("Sesame, October 2026, revised: €1,168.13 per tonne changed to €1,247.17 per tonne");
    expect(page).toContain("Revisions by Eurostat since then: 1. The earlier versions are kept.");
  });
});

describe("a failed update", () => {
  it.each<[string, () => Response | Promise<Response>, string, string]>([
    ["Eurostat refuses", () => new Response("{}", { status: 413 }), "unavailable", "Eurostat answered with error 413."],
    ["Eurostat can't be reached", () => Promise.reject(new TypeError("fetch failed")), "unavailable", "We couldn't reach Eurostat."],
    ["the answer is a web page", () => new Response("<html>"), "invalid", "The answer wasn't readable data."],
    ["the answer has no figures", () => new Response(JSON.stringify({ ...JSON.parse(REAL), value: {} })), "invalid", "There were no usable figures: "],
  ])("when %s, changes no figure, says so and is recorded", async (_, answer, failure, reason) => {
    await update();
    const before = await stored();
    eurostat.answer = answer;
    const state = await update();
    expect(state).toMatchObject({ tone: "problem", message: expect.stringContaining(reason) });
    expect(state?.message).toContain("Nothing was changed");
    expect(await stored()).toEqual(before);
    expect((await attempts())[1]).toMatchObject({ actor_id: USERS.prudent, action: "commodity_prices.update_failed", metadata: { failure, problems: [{ problem: expect.stringContaining(reason) }] } });
    const page = await text(app.page.Prices());
    expect(page).toMatch(failure === "invalid" ? /Last update rejected:.*by Prudence Staff/ : /Last update failed:.*by Prudence Staff/);
    expect(page).toContain("€1,168.13 per tonne"); // still the saved one
  }, 15_000);
  it("on a first try, leaves the references empty and never falls back to the simulated price", async () => {
    eurostat.answer = () => new Response("{}", { status: 404 });
    await update();
    for (const commodity of ["Soybeans", "Sesame", "Lithium"]) {
      const said = await panel(commodity);
      expect(said, commodity).toContain("No figure is available yet.");
      expect(said, commodity).not.toMatch(/560|\$|€/);
    }
  });
  it("saves the good figures when one commodity is missing, and names the other", async () => {
    eurostat.answer = () => new Response(REAL.replace("Lithium carbonates", "Lithium ores"));
    expect(await update()).toEqual({ tone: "problem", message: "68 figures saved. Some figures couldn't be used: Lithium. The history below says why." });
    expect(await panel("Lithium")).toContain("No figure is available yet.");
    expect(await text(app.page.Prices())).toContain("Lithium wasn't in the answer under the name we expect");
  });
  it("is recorded even when it's the database that refuses the figures", async () => {
    eurostat.answer = () => new Response(REAL.replace("12027.19", "0.0001"));
    expect(await update()).toMatchObject({ tone: "problem", message: expect.stringContaining("nothing was changed") });
    expect(await stored()).toEqual([]);
    expect(await attempts()).toMatchObject([{ action: "commodity_prices.update_failed", metadata: { failure: "invalid", problems: [{ problem: "The database refused the figures." }] } }]);
  });
});

describe("the service-role key", () => {
  const everythingSaid = async (...said: unknown[]) => JSON.stringify([said, logged, await attempts()]);

  it("is needed to update, and its absence is explained without asking Eurostat", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expect(await update()).toEqual({ tone: "problem", message: "Updates aren't set up on this server, so nothing was changed." });
    expect(eurostat.asked).toEqual([]);
    expect(await panel("Sesame")).toContain("No figure is available yet."); // reading needs only the person's own session
  });
  it("is never in an answer, a page, the audit log or the server's log", async () => {
    const good = await update();
    eurostat.answer = () => new Response("{}", { status: 500 });
    const failed = await update();
    expect(await everythingSaid(good, failed, await markup(app.page.Prices()))).not.toContain(SERVICE_KEY);
  });
  it.each([["wrong", "wrong-key-never-shown"], ["pasted with a line break, which the client's own error quotes in full", "never-shown\nkey"]])("isn't revealed when it is %s", async (_, key) => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", key);
    const state = await update();
    expect(state).toMatchObject({ tone: "problem", message: expect.stringContaining("nothing was changed") });
    expect(await everythingSaid(state)).not.toContain("never-shown");
    expect(await stored()).toEqual([]);
  });
  const jwt = (claims: object) => `never-shown.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.never-shown`;
  it.each([
    ["the publishable key", "sb_publishable_never-shown", "publishable"],
    ["the older anon key", jwt({ role: "anon", ref: "127.0.0.1" }), "JWT, anon, this project"],
    ["another project's key", jwt({ role: "service_role", ref: "never-shown" }), "JWT, service_role, another project"],
    ["a secret key that was replaced", "sb_secret_never-shown", "secret"],
    ["something else", "wrong-key-never-shown", "not recognised"],
  ])("if it is %s, the person is told that trying again won't help, and the log says what kind it is", async (_, key, kind) => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", key);
    const state = await update();
    expect(state).toEqual({ tone: "problem", message: "The database refused this server's access, so nothing was changed. Trying again won't help: the service-role key saved on the server needs correcting." });
    expect(logged).toEqual([`Price change refused: status 403, code 42501, key: ${kind}`]);
    expect(await everythingSaid(state)).not.toContain("never-shown");
    expect(await attempts()).toEqual([]);
  });
  it("is used for the price functions and nothing else", async () => {
    supabase.state.calls.length = 0;
    await update();
    const signedIn = ["GET /auth/v1/user", expect.stringMatching(/^GET \/rest\/v1\/profiles/)];
    expect(supabase.state.calls).toEqual([...signedIn, "POST /rest/v1/rpc/record_price_update"]);
    const [{ id }] = (await app.data.listPrices()).withdrawable;
    supabase.state.calls.length = 0;
    expect(await withdraw(id)).toMatchObject({ done: expect.any(String) });
    expect(supabase.state.calls).toEqual([...signedIn, "POST /rest/v1/rpc/set_price_withdrawn"]);
  });
});

describe("who may update and review", () => {
  it.each(["investorA", "investorB", "alpha"] as const)("%s is turned away before Eurostat is asked or anything is saved", async (who) => {
    await signIn(who);
    await expect(update()).rejects.toMatchObject({ to: expect.stringMatching(/^\/invest/) });
    await expect(decide(USERS.prudent, "accepted")).rejects.toMatchObject({ to: expect.stringMatching(/^\/invest/) });
    for (const to of ["withdrawn", "reinstated"]) await expect(withdraw(USERS.prudent, to)).rejects.toMatchObject({ to: expect.stringMatching(/^\/invest/) });
    await expect(app.page.Prices()).rejects.toMatchObject({ to: expect.stringMatching(/^\/invest/) });
    expect([eurostat.asked, await stored(), await attempts()]).toEqual([[], [], []]);
  });
  it("someone signed out is sent to the login page", async () => {
    jar.clear();
    await expect(update()).rejects.toMatchObject({ to: "/login" });
    expect(eurostat.asked).toEqual([]);
  });
});

describe("what each person sees", () => {
  const LABELS = {
    Sesame: "Nigerian-origin sesame: EU import unit value, not a Nigerian domestic market price.",
    Soybeans: "Soybeans: unit value of EU imports from all countries outside the EU, not a Nigerian-origin price.",
    Lithium: "Warning. Not comparable with lithium ore or spodumene.",
  };
  it("shows the figure with its label, month, publication date, age, unit, series and source", async () => {
    await update();
    for (const who of ["prudent", "investorA", "investorB", "alpha"] as const) {
      await signIn(who);
      for (const [commodity, label] of Object.entries(LABELS)) {
        const said = await panel(commodity);
        for (const expected of [label, "per tonne", "Month covered October 2026", "Current. This is a monthly figure, not a live price.", "Published 16 Dec 2026", "Series DS-045409:M.EU27_2020.",
          "Eurostat, dataset DS-045409", "It isn't a valuation, and isn't used in exposure, repayments or risk alerts."]) expect(said, `${who}, ${commodity}`).toContain(expected);
        expect(said).not.toMatch(/simulated|560/i);
      }
    }
    expect(await panel("Sesame")).toContain("€1,168.13 per tonne");
  });
  it("appears on an investor's and investee's transaction, without anything private to Prudent", async () => {
    eurostat.answer = () => new Response("{}", { status: 500 });
    await update();
    eurostat.answer = () => new Response(REAL);
    await update();
    for (const [who, role] of [["investorA", "investor"], ["alpha", "investee"]] as const) {
      await signIn(who);
      const page = await text(app.party.PartyTransaction({ role, id: TX.alpha }));
      expect(page, who).toContain("€1,168.13 per tonne");
      expect(page, who).toContain(LABELS.Sesame);
      expect(page, who).not.toMatch(/Prudence Staff|Update from Eurostat|error 500|Accept|Simulated|Lithium/);
    }
  }, 15_000);
  it("has nothing to say about a commodity without a reference", async () => {
    await update();
    expect(await panel("Lithium ore")).toContain("There is no market reference for Lithium ore.");
  });
  it("says how old the figure is, whenever it was fetched", async () => {
    await update();
    for (const [day, words] of [["2027-02-13", "Current."], ["2027-02-14", "Older. A newer month may be available."], ["2027-03-17", "Out of date, by two months or more."]]) {
      vi.setSystemTime(new Date(`${day}T12:00:00Z`));
      expect(await panel("Soybeans"), day).toContain(words);
      await signIn("prudent");
    }
  });
  it("keeps the rest of the page working when a reference can't be read", async () => {
    await db.as("postgres", "alter table public.commodity_prices rename to hidden");
    const said = await panel("Sesame");
    expect(said).toContain("The market reference couldn't be loaded just now. Nothing else on this page is affected.");
    expect(said).not.toContain("€");
  });
  it("lists the simulated record apart from the real ones, for Prudent only", async () => {
    await update();
    expect(await text(app.page.Prices())).toMatch(/Simulated records Made up for demonstration\. They aren't market data.*Simulated: Soybeans, US\$560\.00 per MT/);
  });
});

describe("a flagged figure", () => {
  it("lithium's 91.8% rise is waiting for review, visible, and marked as unreviewed", async () => {
    await update();
    const { toReview } = await app.data.listPrices();
    expect(toReview.map((f) => f.month)).toEqual(["2026-09", "2026-04", "2025-11", "2025-05", "2025-04"]);
    expect(toReview.at(-1)).toMatchObject({ change: expect.closeTo(91.8, 1), unusual: true, implausible: false, shown: true, decision: null });
    expect(await text(app.page.Prices())).toMatch(/Lithium, April 2025: €[\d,.]+ per tonne Unusual change: up 91\.8% on the previous figure\. Investors and investees can see it\./);
  });
  it("one outside the range is held: kept for Prudent, and the last good month shown to everyone", async () => {
    eurostat.answer = () => new Response(revised(140_493_500, "2026-12-16T11:00:00+0100"));
    expect(await update()).toMatchObject({ message: "102 figures saved. 1 held for review. 6 flagged as an unusual change." });
    const [held] = (await app.data.listPrices()).toReview;
    expect(held).toMatchObject({ month: "2026-10", price: 116_813.2373, implausible: true, unusual: true, shown: false });
    const page = await text(app.page.Prices());
    expect(page).toContain("Sesame, October 2026: €116,813.24 per tonne Held: outside the range we expect. Unusual change: up");
    await signIn("investorA");
    expect(await panel("Sesame")).toContain("Month covered September 2026");
    expect(await panel("Sesame")).not.toContain("116,813");

    await signIn("prudent");
    expect(await decide(held.id, "accepted", { reason: "  " })).toMatchObject({ error: "Enter a reason of up to 500 characters." });
    expect(await decide(held.id, "accepted")).toBeNull();
    expect(await decide(held.id, "rejected")).toMatchObject({ message: expect.stringContaining("someone decided on this after you opened it") });
    expect((await app.data.listPrices()).reviewed).toMatchObject([{ id: held.id, decision: "accepted", shown: true }]);
    expect(await text(app.page.Prices())).toContain("Market reference accepted after review Sesame, October 2026: €116,813.24 per tonne Reason: Confirmed with customs data");
    await signIn("investorA");
    expect(await panel("Sesame")).toMatch(/€116,813\.24 per tonne.*Prudent has reviewed this figure\./);
    expect(await panel("Sesame")).not.toContain("Confirmed with customs data");
  });
  it("a decision takes no price from the form, and refuses anything malformed", async () => {
    await update();
    const before = await stored();
    const [{ id }] = (await app.data.listPrices()).toReview;
    const form = new FormData();
    for (const [name, value] of Object.entries({ id, from: "", decision: "accepted", reason: "ok", price: "1", implausible: "false" })) form.set(name, value);
    expect(await app.prices.reviewPrice(null, form)).toBeNull();
    expect(await stored()).toEqual(before);
    for (const [bad, decision] of [["x", "accepted"], [id, "published"]]) expect(await decide(bad, decision)).toMatchObject({ message: expect.stringContaining("Reload the page") });
  });
});

describe("a withdrawn figure", () => {
  const onDisplay = async (commodity = "Sesame") => (await app.data.listPrices()).withdrawable.find((f) => app.data.commodityOf(f.series) === commodity)!;
  const everyone = async (check: (said: string, who: string) => void) => {
    for (const [who, role] of [["investorA", "investor"], ["alpha", "investee"]] as const) {
      await signIn(who);
      check(await text(app.party.PartyTransaction({ role, id: TX.alpha })), who);
    }
    await signIn("prudent");
    check(await panel("Sesame"), "prudent");
  };

  it("leaves every page until it is reinstated, and the month before is shown under its own name", async () => {
    await update();
    const october = await onDisplay();
    expect(october).toMatchObject({ month: "2026-10", price: 1168.1324, shown: true });
    expect(await withdraw(october.id)).toEqual({ reason: "", done: "Withdrawn. It's now in the list above, and can be reinstated." });
    await everyone((said, who) => {
      expect(said, who).toContain("Month covered September 2026");
      expect(said, who).not.toMatch(/1,168\.13|October 2026|withdr|exporter/i);
    });
    const page = await text(app.page.Prices());
    expect(page).toMatch(/Sesame, October 2026: €1,168\.13 per tonne Withdrawn on 24 Dec 2026\. Investors and investees can't see it\. Reinstate this figure/);
    expect(page).toContain("Market reference withdrawn from display Sesame, October 2026: €1,168.13 per tonne Reason: Being checked with the exporter");
    expect(page).not.toMatch(/Sesame, October 2026: [^:]*Rejected/);

    expect(await withdraw(october.id, "reinstated", { reason: "Confirmed after all" })).toBeNull();
    await everyone((said, who) => expect(said, who).toMatch(/€1,168\.13 per tonne.*Month covered October 2026/));
    expect(await text(app.page.Prices())).toContain("Market reference reinstated Sesame, October 2026: €1,168.13 per tonne Reason: Confirmed after all");
    expect((await attempts()).map((entry) => [entry.actor_id, entry.actor_role, entry.action, entry.metadata.executed_as])).toEqual(["updated", "withdrawn", "reinstated"].map((what) => [USERS.prudent, "authenticated", `commodity_prices.${what}`, "service_role"]));
  }, 15_000);
  it("isn't brought back by updating again, but a different figure from Eurostat is shown", async () => {
    await update();
    const { id } = await onDisplay();
    await withdraw(id);
    for (const answer of [REAL, REAL, REAL.replace("2026-12-16T11:00:00+0100", "2027-01-18T11:00:00+0100")]) {
      eurostat.answer = () => new Response(answer);
      expect(await update()).toEqual({ tone: "done", message: "Already up to date with Eurostat." });
      expect(await panel("Sesame")).toContain("Month covered September 2026");
    }
    eurostat.answer = () => new Response(revised(1_500_000));
    await update();
    expect(await panel("Sesame")).toMatch(/€1,247\.17 per tonne.*Month covered October 2026.*Published 18 Jan 2027/);
    eurostat.answer = () => new Response(revised(1_404_935, "2027-02-16T11:00:00+0100"));
    expect(await update()).toEqual({ tone: "done", message: "1 figure saved. 1 kept off display, because someone withdrew or rejected the same figure before." });
    expect(await panel("Sesame")).toContain("€1,247.17 per tonne");
    const page = await text(app.page.Prices());
    expect(page).toContain("Sesame, October 2026, kept off display: €1,168.13 per tonne, the same figure as one withdrawn or rejected before");
    expect(page).toContain("A later release has replaced it.");
  }, 15_000);
  it("shows an earlier release of the month if there is one, which can be withdrawn too", async () => {
    await update();
    eurostat.answer = () => new Response(revised(1_500_000));
    await update();
    await withdraw((await onDisplay()).id);
    expect(await panel("Sesame")).toMatch(/€1,168\.13 per tonne.*Month covered October 2026.*Published 16 Dec 2026/);
    const earlier = await onDisplay();
    expect(earlier.price).toBe(1168.1324);
    await withdraw(earlier.id);
    expect(await panel("Sesame")).toContain("Month covered September 2026");
    expect((await app.data.listPrices()).withdrawn.map((f) => f.price)).toEqual([1247.1741, 1168.1324]);
  });
  it("goes in one list only, and an older flagged release that returns to display can still be reviewed", async () => {
    const release = (value: number, month: string) => { eurostat.answer = () => new Response(revised(value, `${month}T11:00:00+0100`)); return update(); };
    const sesame = async () => {
      const { toReview, reviewed, withdrawn, withdrawable } = await app.data.listPrices();
      const [review, done, off, offered] = [toReview, reviewed, withdrawn, withdrawable].map((list) => list.filter((f) => f.month === "2026-10" && app.data.commodityOf(f.series) === "Sesame"));
      return { review, done, off, offered };
    };
    await release(2_100_000, "2026-12-16"); // up by more than 30%, so flagged
    await release(1_404_935, "2027-01-18");
    const { offered: [normal] } = await sesame();
    await withdraw(normal.id);
    expect(await sesame()).toMatchObject({ review: [{ unusual: true, shown: true }], done: [], off: [{ id: normal.id }], offered: [] });

    const { review: [high] } = await sesame();
    await decide(high.id, "rejected");
    await release(1_500_000, "2027-02-16");
    await release(2_100_000, "2027-03-16"); // the rejected figure again: flagged, and kept off display
    const after = await sesame();
    expect(after).toMatchObject({ review: [], done: [], offered: [{ price: 1247.1741 }] });
    expect(after.off.map((f) => [f.price, f.unusual, f.shown])).toEqual([[expect.closeTo(1746.04, 1), true, false], [1168.1324, false, false]]);
    expect(await panel("Sesame")).toContain("€1,247.17 per tonne");
  }, 15_000);
  it("leaves nothing on display when every month is withdrawn, and never falls back to a simulated price", async () => {
    await update();
    await db.as("postgres", "update public.commodity_prices set withdrawn_at = now() where commodity = 'Soybeans' and not is_simulated");
    for (const who of ["prudent", "investorA"] as const) {
      await signIn(who);
      expect(await panel("Soybeans")).toContain("No figure is available yet.");
      expect(await panel("Soybeans")).not.toMatch(/560|\$|€/);
    }
  });
  it("must be real, unflagged and still on display; flagged figures aren't offered", async () => {
    await update();
    const { withdrawable, toReview } = await app.data.listPrices();
    expect([withdrawable.length, toReview.length]).toEqual([97, 5]);
    expect(withdrawable.filter((f) => f.unusual || f.implausible)).toEqual([]);
    const before = await stored(), [{ id }] = withdrawable;
    expect(await withdraw(toReview[0].id)).toMatchObject({ message: expect.stringContaining("couldn't confirm") });
    for (const [bad, to] of [["", "withdrawn"], ["x", "withdrawn"], [id, "rejected"], [id, ""]]) expect(await withdraw(bad, to)).toMatchObject({ message: expect.stringContaining("Reload the page") });
    expect(await withdraw(id, "withdrawn", { reason: "  " })).toEqual({ id, reason: "", error: "Enter a reason of up to 500 characters." });
    expect(await attempts()).toHaveLength(1);
    await withdraw(id, "withdrawn", { price: "1", withdrawn_at: "2020-01-01" });
    expect(await withdraw(id)).toMatchObject({ id, message: expect.stringContaining("someone decided on this after you opened it") });
    expect(await stored()).toEqual(before); // no price came from the form
    expect(await attempts()).toHaveLength(2);
  });
  it("isn't withdrawn, and the key isn't shown, when the decision can't be saved", async () => {
    await update();
    const { id } = await onDisplay();
    for (const key of ["", "wrong-key-never-shown", "never-shown\nkey"]) {
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", key);
      const state = await withdraw(id);
      expect(state).toMatchObject({ reason: "Being checked with the exporter", message: expect.any(String) });
      expect(JSON.stringify([state, logged, await attempts()])).not.toContain("never-shown");
    }
    expect(await onDisplay()).toMatchObject({ id });
  });
});
