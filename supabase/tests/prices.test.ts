import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MODES, TestDb, TX, USERS, type Who } from "./harness";

type Observation = Record<string, unknown>;
const SERIES = "DS-045409:M.EU27_2020.NG.120740.1";
const DECEMBER = "2026-12-16T10:00:00Z", JANUARY = "2027-01-18T10:00:00Z";
const sesame = (over: Observation = {}): Observation => ({
  commodity: "Sesame", series_code: SERIES, description: "What it measures", month: "2026-10-01",
  trade_value: 1_404_935, trade_quantity: 12_027.19, change_pct: 2.5, implausible: false, unusual_move: false, ...over,
});

describe.each(MODES)("market prices ($mode)", ({ autoExpose }) => {
  let db: TestDb;
  beforeAll(async () => { db = await TestDb.create(autoExpose); });
  afterAll(() => db.close());
  beforeEach(() => db.begin());
  afterEach(() => db.rollback());

  const CALL = "select public.record_price_update($1::uuid, $2, $3, $4::timestamptz, $5::jsonb, $6::jsonb, $7) as result";
  async function record(observations: Observation[], { who = "service_role" as Who, actor = USERS.prudent as string | null, published = DECEMBER as string | null, problems = [] as Observation[], failure = null as string | null } = {}) {
    const [{ result }] = await db.as<{ result: { saved: Observation[]; unchanged: number; problems: Observation[] } }>(who, CALL,
      [actor, "Eurostat", "https://example.test/request", published, JSON.stringify(observations), JSON.stringify(problems), failure]);
    return result;
  }
  const review = (id: string, decision: string | null, { who = "service_role" as Who, actor = USERS.prudent, from = null as string | null, reason = "Checked against customs data" as string | null } = {}) =>
    db.as(who, "select public.review_price($1, $2, $3, $4, $5)", [actor, id, from, decision, reason]);
  const withdraw = (id: string, off: boolean | null = true, { who = "service_role" as Who, actor = USERS.prudent as string | null, reason = "Being checked with the exporter" as string | null } = {}) =>
    db.as(who, "select public.set_price_withdrawn($1, $2, $3, $4)", [actor, id, off, reason]);
  const saved = (who: Who = "postgres", where = "not is_simulated") => db.as<{ id: string; price: string; is_published: boolean }>(who, `select * from public.commodity_prices where ${where} order by observed_at, published_at`);
  const audit = () => db.as<{ actor_id: string; actor_role: string; action: string; entity_id: string | null; metadata: Record<string, unknown> }>("prudent", "select * from public.audit_log where entity_type = 'commodity_prices' order by created_at, id");
  /** A row as the server would save it, to try changing one thing about. */
  const insert = (over: Observation) => {
    const row = { commodity: "Sesame", price: 1168.1324, currency: "EUR", unit: "MT", source: "Eurostat", is_simulated: false, observed_at: "2026-10-01T00:00:00Z",
      series_code: SERIES, description: "x", source_url: "x", published_at: DECEMBER, trade_value: 1_404_935, trade_quantity: 12_027.19, ...over };
    const sent = JSON.stringify(row);
    return db.as("postgres", `insert into public.commodity_prices (${Object.keys(row)}) select ${Object.keys(row)} from json_populate_record(null::public.commodity_prices, $1::json)`, [sent]);
  };

  describe("who can write", () => {
    it("no signed-in user can call any of the three functions, Prudent included", async () => {
      for (const who of ["prudent", "investorA", "alpha", "noProfile", "anon"] as const) {
        await expect(record([sesame()], { who }), who).rejects.toThrow(/permission denied/);
        await expect(review(USERS.prudent, "accepted", { who }), who).rejects.toThrow(/permission denied/);
        for (const off of [true, false]) await expect(withdraw(USERS.prudent, off, { who }), who).rejects.toThrow(/permission denied/);
      }
      expect(await saved()).toEqual([]);
    });
    it("nobody can write to the table directly, not even the service role", async () => {
      await record([sesame({ unusual_move: true })]);
      for (const who of ["prudent", "investorA", "alpha", "anon", "service_role"] as const) {
        for (const sql of [
          "insert into public.commodity_prices (commodity, price, currency, unit, source, observed_at) values ('Sesame', 1, 'EUR', 'MT', 'x', now())",
          "update public.commodity_prices set price = 1", "update public.commodity_prices set review_decision = 'accepted', reviewed_at = now()",
          "update public.commodity_prices set withdrawn_at = now()", "update public.commodity_prices set withdrawn_at = null", "delete from public.commodity_prices", "truncate public.commodity_prices",
        ]) await expect(db.as(who, sql), `${who}: ${sql}`).rejects.toThrow(/permission denied/);
      }
    });
    it("the server is refused unless it names a Prudent user", async () => {
      for (const actor of [USERS.investorA, USERS.alpha, USERS.noProfile, null]) {
        await expect(record([sesame()], { actor }), String(actor)).rejects.toMatchObject({ code: "42501" });
        await expect(record([], { actor, failure: "unavailable" }), String(actor)).rejects.toMatchObject({ code: "42501" });
      }
      await record([sesame({ unusual_move: true })]);
      const [{ id }] = await saved();
      await expect(review(id, "accepted", { actor: USERS.investorA })).rejects.toMatchObject({ code: "42501" });
    });
  });

  describe("who can read", () => {
    it("investors and investees see published real figures only; Prudent sees everything", async () => {
      await record([sesame(), sesame({ month: "2026-09-01", implausible: true }), sesame({ month: "2026-08-01", unusual_move: true })]);
      const months = async (who: Who) => (await db.as<{ m: string }>(who, "select to_char(observed_at at time zone 'UTC', 'YYYY-MM') m from public.commodity_prices order by 1")).map((r) => r.m);
      for (const who of ["investorA", "investorB", "alpha"] as const) expect(await months(who), who).toEqual(["2026-08", "2026-10"]);
      expect(await months("prudent")).toHaveLength(4); // and the simulated one
      expect(await months("noProfile")).toEqual([]);
      await expect(months("anon")).rejects.toThrow(/permission denied/);
      expect(await db.as("investorA", "select * from public.audit_log")).toEqual([]);
    });
  });

  describe("simulated and real", () => {
    it("the simulated soybean price is still there, still marked, and never published", async () => {
      expect(await saved("prudent", "is_simulated")).toMatchObject([{ commodity: "Soybeans", price: "560.0000", currency: "USD", source: "Simulated reference", is_simulated: true, is_published: false, series_code: null }]);
    });
    it("a simulated price can't carry a source, and a real one can't lack one", async () => {
      await insert({});
      for (const field of ["series_code", "description", "source_url", "published_at", "trade_value", "trade_quantity"]) {
        await expect(insert({ observed_at: "2026-09-01T00:00:00Z", [field]: null }), field).rejects.toThrow(/price_has_its_source|price_is_the_published_figure/);
      }
      await expect(insert({ is_simulated: true })).rejects.toThrow(/price_has_its_source/);
      await expect(db.as("postgres", "update public.commodity_prices set withdrawn_at = now() where is_simulated")).rejects.toThrow(/price_has_its_source/);
    });
  });

  describe("what is saved", () => {
    it("works the price out itself from what was published, and keeps both", async () => {
      await record([{ ...sesame(), price: 999_999 }]); // an offered price is ignored
      expect(await saved()).toMatchObject([{ price: "1168.1324", currency: "EUR", unit: "MT", trade_value: "1404935.00", trade_quantity: "12027.190", series_code: SERIES,
        description: "What it measures", source: "Eurostat", source_url: "https://example.test/request", is_simulated: false, is_published: true }]);
    });
    it.each<[string, Observation]>([
      ["a price that isn't value over weight", { price: 1168.14 }], ["a price ten times too high", { price: 11_681.324 }], ["another currency", { currency: "USD" }], ["another unit", { unit: "KG" }],
      ["the middle of a month", { observed_at: "2026-10-15T00:00:00Z" }], ["a month published before it ended", { published_at: "2026-10-31T23:00:00Z" }],
      ["zero", { price: 0, trade_value: 0 }], ["not a number", { price: "NaN", trade_value: "NaN" }], ["a negative weight", { trade_quantity: -1, price: -1 }],
      ["a review nobody asked for", { review_decision: "accepted", reviewed_at: DECEMBER }],
    ])("refuses %s, even from the database owner", async (_, over) => {
      await expect(insert(over)).rejects.toThrow(/check constraint/);
    });
    it("saves nothing at all if any figure is refused", async () => {
      await expect(record([sesame(), sesame({ month: "2026-09-01", trade_quantity: 0 })])).rejects.toThrow();
      expect(await saved()).toEqual([]);
      expect(await audit()).toEqual([]);
    });
    it("can't be changed or deleted afterwards, even by the database owner", async () => {
      await record([sesame()]);
      for (const sql of ["update public.commodity_prices set price = 1", "update public.commodity_prices set unusual_move = true", "update public.commodity_prices set is_simulated = true",
        "delete from public.commodity_prices where not is_simulated", "delete from public.commodity_prices where is_simulated"]) {
        await expect(db.as("postgres", sql), sql).rejects.toThrow("A saved price is never changed or deleted");
      }
      await expect(db.as("postgres", "truncate public.commodity_prices")).rejects.toThrow();
    });
  });

  describe("asking again", () => {
    it("adds nothing when nothing has changed, but records the attempt", async () => {
      await record([sesame(), sesame({ month: "2026-09-01" })]);
      expect(await record([sesame(), sesame({ month: "2026-09-01" })])).toMatchObject({ saved: [], unchanged: 2 });
      expect(await record([sesame()], { published: JANUARY })).toMatchObject({ saved: [], unchanged: 1 }); // a newer release, same figure
      expect(await saved()).toHaveLength(2);
      expect(await audit()).toHaveLength(3);
    });
    it("keeps the old figure beside a revised one, and records both", async () => {
      await record([sesame()]);
      const result = await record([sesame({ trade_value: 1_500_000 })], { published: JANUARY });
      expect(result.saved).toEqual([{ commodity: "Sesame", currency: "EUR", series: SERIES, month: "2026-10", price: 1247.1741, previous: 1168.1324 }]);
      expect((await saved()).map((row) => row.price)).toEqual(["1168.1324", "1247.1741"]);
      expect((await audit())[1].metadata).toMatchObject({ saved: result.saved });
    });
    it("won't take different figures from the same release or an older one", async () => {
      await record([sesame()], { published: JANUARY });
      for (const published of [JANUARY, DECEMBER]) {
        expect(await record([sesame({ trade_value: 1 }), sesame({ month: "2026-09-01" })], { published })).toMatchObject({
          problems: [{ commodity: "Sesame", month: "2026-10", problem: "differs from the saved figure without a newer release" }],
        });
      }
      expect((await saved()).map((row) => row.price)).toEqual(["1168.1324", "1168.1324"]);
    });
    it("refuses a second row for the same month in the same release", async () => {
      await record([sesame()]);
      await expect(insert({})).rejects.toMatchObject({ code: "23505" });
    });
  });

  describe("the audit log", () => {
    it("names the signed-in person as who did it, every time, and keeps the role that ran it apart", async () => {
      await record([sesame({ unusual_move: true }), sesame({ month: "2026-09-01" })]);
      const [plain, flagged] = await saved();
      await review(flagged.id, "accepted");
      await review(flagged.id, "rejected", { from: "accepted" });
      await withdraw(plain.id);
      await withdraw(plain.id, false);
      await record([], { failure: "unavailable", published: null });
      expect((await audit()).map((entry) => [entry.action, entry.actor_id, entry.actor_role, entry.metadata.executed_as])).toEqual(
        ["updated", "accepted", "rejected", "withdrawn", "reinstated", "update_failed"].map((what) => [`commodity_prices.${what}`, USERS.prudent, "authenticated", "service_role"]));
      // The same as anything else that person does.
      await db.as("prudent", "update public.transactions set deviation_threshold_pct = 45 where id = $1", [TX.alpha]);
      expect(await db.as("prudent", "select actor_id, actor_role from public.audit_log where action = 'transactions.updated' order by created_at desc limit 1")).toEqual([{ actor_id: USERS.prudent, actor_role: "authenticated" }]);
    });
    it("shows when it was run from the database instead of by the app", async () => {
      await record([sesame()], { who: "postgres" });
      expect(await audit()).toMatchObject([{ actor_id: USERS.prudent, metadata: { executed_as: "postgres" } }]);
    });
    it("records who asked, and what was saved, held and flagged", async () => {
      await record([sesame(), sesame({ month: "2026-09-01", implausible: true, unusual_move: true, change_pct: 91.8 })], { problems: [{ commodity: "Soybeans", problem: "has no figures in the answer" }] });
      expect(await audit()).toMatchObject([{ actor_id: USERS.prudent, actor_role: "authenticated", action: "commodity_prices.updated", metadata: {
        source: "Eurostat", unchanged: 0, problems: [{ commodity: "Soybeans", problem: "has no figures in the answer" }],
        saved: [{ month: "2026-09", held: true, unusual: true, change_pct: 91.8 }, { month: "2026-10", price: 1168.1324 }],
      } }]);
    });
    it("records a failed attempt, which saves nothing", async () => {
      await record([sesame()], { failure: "unavailable", published: null, problems: [{ problem: "Eurostat didn't answer in time." }] });
      expect(await saved()).toEqual([]);
      expect(await audit()).toMatchObject([{ actor_id: USERS.prudent, action: "commodity_prices.update_failed", metadata: { failure: "unavailable", saved: [], problems: [{ problem: "Eurostat didn't answer in time." }] } }]);
    });
  });

  describe("reviewing a flagged figure", () => {
    const flagged = async (over: Observation) => { await record([sesame(over)]); return (await saved())[0].id; };
    const visible = async () => (await saved("investorA")).length === 1;

    it("a held figure is hidden until accepted, and hidden again if that is changed", async () => {
      const id = await flagged({ implausible: true });
      expect(await visible()).toBe(false);
      await review(id, "accepted");
      expect(await visible()).toBe(true);
      await review(id, "rejected", { from: "accepted", reason: "Wrong unit after all" });
      expect(await visible()).toBe(false);
      expect((await saved())[0].price).toBe("1168.1324"); // kept, whatever is decided
      expect((await audit()).slice(1)).toMatchObject([
        { actor_id: USERS.prudent, action: "commodity_prices.accepted", entity_id: id, metadata: { month: "2026-10", price: 1168.1324, reason: "Checked against customs data" } },
        { actor_id: USERS.prudent, action: "commodity_prices.rejected", entity_id: id, metadata: { previous_decision: "accepted", reason: "Wrong unit after all" } },
      ]);
    });
    it("an unusual change is visible unless rejected", async () => {
      const id = await flagged({ unusual_move: true, change_pct: 91.8 });
      expect(await visible()).toBe(true);
      await review(id, "rejected");
      expect(await visible()).toBe(false);
    });
    it("needs a flagged figure, a decision, a reason, and the latest view of it", async () => {
      const id = await flagged({ unusual_move: true });
      for (const reason of [null, "", "  ", "x".repeat(501)]) await expect(review(id, "accepted", { reason })).rejects.toThrow(/reason/);
      for (const decision of [null, "", "published"]) await expect(review(id, decision)).rejects.toThrow(/decision/);
      await expect(review(USERS.prudent, "accepted")).rejects.toThrow("Only a flagged price can be reviewed");
      await review(id, "accepted");
      await expect(review(id, "rejected")).rejects.toMatchObject({ code: "PT409" }); // still showing no decision
      await expect(review(id, "accepted", { from: "accepted" })).rejects.toMatchObject({ code: "PT409" });
      await record([sesame({ month: "2026-09-01" })]);
      const plain = (await saved("postgres", "not is_simulated and not unusual_move"))[0].id;
      await expect(review(plain, "rejected")).rejects.toThrow("Only a flagged price can be reviewed");
      const [simulated] = await saved("postgres", "is_simulated");
      await expect(review(simulated.id, "accepted")).rejects.toThrow("Only a flagged price can be reviewed");
    });
  });

  describe("withdrawing a figure and putting it back", () => {
    const plain = async () => { await record([sesame()]); return (await saved())[0].id; };
    /** The prices each kind of person can read, which is what row-level security allows them. */
    const seen = async () => {
      const lists = await Promise.all((["investorA", "investorB", "alpha"] as const).map(async (who) => (await saved(who)).map((row) => row.price)));
      expect(new Set(lists.map(String)).size).toBe(1);
      return lists[0];
    };
    /** Everything Eurostat published and we worked out, so all of a row but the decision about showing it. */
    const observations = () => db.as("postgres", "select to_jsonb(p) - 'withdrawn_at' - 'is_published' as row from public.commodity_prices p order by id");

    it("hides it from investors and investees, and shows it again, without touching the observation", async () => {
      const id = await plain(), before = await observations();
      expect(await seen()).toEqual(["1168.1324"]);
      await withdraw(id);
      expect(await seen()).toEqual([]);
      expect(await saved("prudent")).toMatchObject([{ id, price: "1168.1324", is_published: false, withdrawn_at: expect.anything() }]);
      await withdraw(id, false, { reason: "The exporter confirmed it" });
      expect(await seen()).toEqual(["1168.1324"]);
      expect(await saved("prudent")).toMatchObject([{ id, is_published: true, withdrawn_at: null }]);
      expect(await observations()).toEqual(before);
    });
    it("records who, when, which price and why, each time", async () => {
      const id = await plain();
      await withdraw(id);
      await withdraw(id, false, { reason: "The exporter confirmed it" });
      const what = { commodity: "Sesame", series: SERIES, month: "2026-10", price: 1168.1324, published_at: expect.stringMatching(/^2026-12-16/) };
      expect((await audit()).slice(1)).toMatchObject([
        { actor_id: USERS.prudent, actor_role: "authenticated", action: "commodity_prices.withdrawn", entity_id: id, created_at: expect.any(Date), metadata: { ...what, reason: "Being checked with the exporter" } },
        { actor_id: USERS.prudent, actor_role: "authenticated", action: "commodity_prices.reinstated", entity_id: id, created_at: expect.any(Date), metadata: { ...what, reason: "The exporter confirmed it" } },
      ]);
    });
    it("is not a rejection: no review decision is made about the figure", async () => {
      const id = await plain();
      await withdraw(id);
      expect(await saved()).toMatchObject([{ review_decision: null, reviewed_at: null, implausible: false, unusual_move: false }]);
      await expect(review(id, "rejected")).rejects.toThrow("Only a flagged price can be reviewed");
    });
    it("needs a real, unflagged figure, a decision, a reason, a Prudent user, and the latest view of it", async () => {
      const id = await plain();
      for (const reason of [null, "", " \n ", "x".repeat(501)]) await expect(withdraw(id, true, { reason })).rejects.toThrow(/reason/);
      await expect(withdraw(id, null)).rejects.toThrow(/decision/);
      for (const actor of [USERS.investorA, USERS.alpha, USERS.noProfile, null]) await expect(withdraw(id, true, { actor }), String(actor)).rejects.toMatchObject({ code: "42501" });
      await expect(withdraw(id, false)).rejects.toMatchObject({ code: "PT409" }); // it isn't withdrawn
      await withdraw(id);
      await expect(withdraw(id)).rejects.toMatchObject({ code: "PT409" });
      await withdraw(id, false);
      await expect(withdraw(id, false)).rejects.toMatchObject({ code: "PT409" });

      await record([sesame({ month: "2026-09-01", unusual_move: true }), sesame({ month: "2026-08-01", implausible: true })]);
      const others = [...await saved("postgres", "implausible or unusual_move or is_simulated"), { id: USERS.prudent }];
      expect(others).toHaveLength(4);
      for (const other of others) await expect(withdraw(other.id)).rejects.toThrow("Only a real price that is not flagged can be withdrawn");
      expect((await audit()).filter((entry) => /withdrawn|reinstated/.test(entry.action))).toHaveLength(2); // refusals leave no entry
    });
    it("stays withdrawn however often the same figure is fetched again", async () => {
      const id = await plain();
      await withdraw(id);
      for (const published of [DECEMBER, DECEMBER, JANUARY, "2027-02-16T10:00:00Z"]) {
        expect(await record([sesame()], { published })).toMatchObject({ saved: [], unchanged: 1 });
        expect(await seen()).toEqual([]);
      }
      expect(await saved()).toMatchObject([{ id }]);
    });
    it("stays off display when Eurostat goes back to the same figure after a different one", async () => {
      const [other, back] = [sesame({ trade_value: 1_500_000 }), sesame({ unusual_move: true, change_pct: 40 })];
      await withdraw(await plain());
      await record([other], { published: JANUARY });
      expect(await seen()).toEqual(["1247.1741"]); // a different figure is a new observation, so it is shown
      expect((await record([back], { published: "2027-02-16T10:00:00Z" })).saved).toMatchObject([{ price: 1168.1324, previous: 1247.1741, withdrawn: true }]);
      expect(await seen()).toEqual(["1247.1741"]);
      expect((await audit()).at(-1)!.metadata).toMatchObject({ saved: [{ withdrawn: true }] });

      const newest = (await saved()).at(-1)!;
      await withdraw(newest.id, false); // a person can still put it back, flagged or not
      expect(await seen()).toEqual(["1247.1741", "1168.1324"]);
      await record([other], { published: "2027-03-16T10:00:00Z" });
      expect((await record([back], { published: "2027-04-16T10:00:00Z" })).saved).toMatchObject([{ price: 1168.1324 }]);
      expect((await seen()).at(-1)).toBe("1168.1324"); // the last decision on this figure was to show it
    });
    it("a rejected figure stays off display in the same way, and reinstating one that is held doesn't publish it", async () => {
      const wrong = sesame({ implausible: true });
      await record([wrong]);
      await review((await saved())[0].id, "rejected");
      await record([sesame({ trade_value: 1_500_000 })], { published: JANUARY });
      expect((await record([wrong], { published: "2027-02-16T10:00:00Z" })).saved).toMatchObject([{ held: true, withdrawn: true }]);
      await withdraw((await saved()).at(-1)!.id, false);
      expect(await seen()).toEqual(["1247.1741"]); // held, until someone accepts it
    });
  });

  it("changes nothing else without exchange rates: exposure, repayments, alerts, reports and transactions are as they were", async () => {
    const TABLES = ["organizations", "profiles", "transactions", "monitoring_reports", "repayments", "risk_alerts", "recommendations", "evidence_files"];
    const everything = async () => {
      const rows: unknown[] = await db.as("postgres", "select id, public.outstanding_principal(t) from public.transactions t order by id");
      for (const table of TABLES) rows.push(await db.as("postgres", `select * from public.${table} order by id`));
      return rows;
    };
    const before = await everything();
    await record([sesame({ trade_value: 9e12, implausible: true, unusual_move: true })]);
    await review((await saved())[0].id, "accepted");
    await record([sesame({ month: "2026-09-01" })]);
    const [{ id }] = await saved("postgres", "not is_simulated and not implausible");
    await withdraw(id);
    await withdraw(id, false);
    expect(await everything()).toEqual(before);
    const uses = await db.as("postgres", `select p.proname from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.prosrc like '%commodity_prices%' order by 1`);
    expect(uses.map((row) => row.proname)).toEqual(["record_exchange_rates", "record_price_update", "reference_in_naira", "review_price", "set_price_withdrawn"]);
  });
});
