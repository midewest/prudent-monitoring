import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { inNaira, type RatesByMonth } from "../../src/lib/prices/naira";
import { benchmarkFor, COMMODITIES, seriesCode } from "../../src/lib/prices/references";
import { MODES, TestDb, TX, USERS, publishVolume, type Who } from "./harness";

const SESAME = "DS-045409:M.EU27_2020.NG.120740.1", SOYA = "IMF.RES,PCPS:G001.PSOYB.USD.M";
const RATES = [["NGN", "2026-09-01", 1567.85], ["NGN", "2026-10-01", 1528.15], ["NGN", "2026-11-01", 1528.55], ["USD", "2026-09-01", 1.1643], ["USD", "2026-10-01", 1.1355], ["USD", "2026-11-01", 1.113]] as const;

describe.each(MODES)("exchange rates and price alerts ($mode)", ({ autoExpose }) => {
  let db: TestDb;
  beforeAll(async () => { db = await TestDb.create(autoExpose); });
  afterAll(() => db.close());
  beforeEach(() => db.begin());
  afterEach(() => db.rollback());

  async function rates(rows: readonly (readonly [string, string, number])[] = RATES, { who = "service_role" as Who, actor = USERS.prudent as string | null, failure = null as string | null } = {}) {
    const [{ result }] = await db.as<{ result: { rates_saved: number; unchanged: number; problems: Record<string, unknown>[] } }>(who,
      "select public.record_exchange_rates($1::uuid, 'European Commission', 'https://example.test/rates', $2::jsonb, '[]'::jsonb, $3) as result",
      [actor, JSON.stringify(rows.map(([currency, month, per_euro]) => ({ currency, month, per_euro }))), failure]);
    return result;
  }
  type Priced = { month: string; price: number; implausible?: boolean };
  /** Sesame in euros, as Eurostat publishes it: a value for 1,000 tonnes. */
  const sesame = (rows: Priced[], published = "2026-12-16T10:00:00Z") => prices(SESAME, "Sesame", rows.map(({ price, ...row }) => ({ ...row, trade_value: price * 1_000, trade_quantity: 10_000 })), published);
  const soya = (rows: Priced[], published = "2026-12-11T10:00:00Z") => prices(SOYA, "Soybeans", rows.map(({ price, ...row }) => ({ ...row, quoted_price: price })), published);
  const prices = (series: string, commodity: string, rows: Record<string, unknown>[], published: string) =>
    db.as("service_role", "select public.record_price_update($1::uuid, 'A source', 'https://example.test/', $2::timestamptz, $3::jsonb)",
      [USERS.prudent, published, JSON.stringify(rows.map((row) => ({ commodity, series_code: series, description: "What it is", change_pct: null, implausible: false, unusual_move: false, ...row, month: `${row.month}-01` })))]);
  const priceAlerts = (tx = TX.alpha, who: Who = "prudent") =>
    db.as<{ status: string; detail: string; resolution: string | null; fall_pct: string }>(who, "select * from public.risk_alerts where transaction_id = $1 and kind = 'price_fall' order by created_at", [tx]);
  const set = (change: string, tx = TX.alpha) => db.affected("prudent", `update public.transactions set ${change} where id = '${tx}'`);
  const FELL = [{ month: "2026-09", price: 1279.65 }, { month: "2026-10", price: 1168.1324 }];

  describe("exchange rates", () => {
    it("come in only through the server, on behalf of Prudent", async () => {
      for (const who of ["prudent", "investorA", "alpha", "anon"] as const) await expect(rates(RATES, { who }), who).rejects.toThrow(/permission denied/);
      for (const actor of [USERS.investorA, USERS.noProfile, null]) await expect(rates(RATES, { actor })).rejects.toMatchObject({ code: "42501" });
      for (const who of ["prudent", "investorA", "alpha", "anon", "service_role"] as const) {
        for (const sql of ["insert into public.exchange_rates (currency, month, per_euro, source, source_url) values ('NGN', '2026-10-01', 1, 'x', 'x')", "update public.exchange_rates set per_euro = 1", "delete from public.exchange_rates", "truncate public.exchange_rates"]) {
          await expect(db.as(who, sql), `${who}: ${sql}`).rejects.toThrow(/permission denied/);
        }
      }
    });
    it("can be read by anyone with a role here, and by nobody else", async () => {
      await rates();
      for (const who of ["prudent", "investorA", "investorB", "alpha"] as const) expect(await db.as(who, "select 1 from public.exchange_rates"), who).toHaveLength(6);
      expect(await db.as("noProfile", "select 1 from public.exchange_rates")).toEqual([]);
      await expect(db.as("anon", "select 1 from public.exchange_rates")).rejects.toThrow(/permission denied/);
    });
    it("are saved once, never changed, and a different one published later is reported and not used", async () => {
      expect(await rates()).toMatchObject({ rates_saved: 6, unchanged: 0 });
      expect(await rates()).toMatchObject({ rates_saved: 0, unchanged: 6 });
      const again = await rates([["NGN", "2026-10-01", 1600]]);
      expect(again).toMatchObject({ rates_saved: 0, problems: [{ commodity: "NGN", month: "2026-10", problem: "is now published as 1600. The saved rate, 1528.15, was kept" }] });
      for (const sql of ["update public.exchange_rates set per_euro = 1", "delete from public.exchange_rates", "truncate public.exchange_rates"]) await expect(db.as("postgres", sql), sql).rejects.toThrow();
      const log = await db.as<{ action: string }>("prudent", "select action from public.audit_log where entity_type = 'commodity_prices' order by created_at, id");
      expect(log.map((row) => row.action)).toEqual(Array(3).fill("commodity_prices.rates_updated"));
    });
    it("a failed attempt saves nothing and is recorded", async () => {
      await rates([], { failure: "unavailable" });
      expect(await db.as("prudent", "select action, actor_id from public.audit_log where entity_type = 'commodity_prices'")).toEqual([{ action: "commodity_prices.rates_update_failed", actor_id: USERS.prudent }]);
    });
    it.each([["another currency", ["GBP", "2026-10-01", 1]], ["the middle of a month", ["NGN", "2026-10-15", 1500]], ["zero", ["NGN", "2026-10-01", 0]], ["a negative", ["NGN", "2026-10-01", -1]]] as const)("refuses %s", async (_, row) => {
      await expect(rates([row])).rejects.toThrow(/check constraint/);
    });
  });

  describe("a price in US dollars", () => {
    it("is saved as published, and only from the IMF", async () => {
      await soya([{ month: "2026-11", price: 445.1724 }]);
      expect(await db.as("investorA", "select price::float8, currency, unit, trade_value, is_published from public.commodity_prices where series_code = $1", [SOYA]))
        .toEqual([{ price: 445.1724, currency: "USD", unit: "MT", trade_value: null, is_published: true }]);
      await expect(prices(SESAME, "Sesame", [{ month: "2026-11", quoted_price: 1000 }], "2026-12-16T10:00:00Z")).rejects.toThrow(/price_is_the_published_figure/);
      await expect(soya([{ month: "2026-10", price: 0 }])).rejects.toThrow(/price_is_the_published_figure/);
    });
    it("is saved once, and again only if it is revised", async () => {
      for (const [price, published] of [[445.1724, "2026-12-11"], [445.1724, "2027-01-12"], [446, "2027-02-11"]] as const) await soya([{ month: "2026-11", price }], `${published}T10:00:00Z`);
      expect(await db.as("postgres", "select price::float8 p from public.commodity_prices where series_code = $1 order by price", [SOYA])).toEqual([{ p: 445.1724 }, { p: 446 }]);
    });
  });

  describe("a reference in naira", () => {
    const inDatabase = (series: string) => db.as<{ m: string; price: number }>("postgres", "select to_char(month, 'YYYY-MM') m, price::float8 from private.reference_in_naira($1)", [series]);
    it("is the published price at that month's own rate, exactly as the app works it out", async () => {
      await rates();
      const euros = [...FELL, { month: "2026-11", price: 999.9999 }], dollars = [{ month: "2026-10", price: 458.83 }, { month: "2026-11", price: 445.1724 }];
      await sesame(euros, "2027-01-16T10:00:00Z");
      await soya(dollars);
      const byMonth: RatesByMonth = new Map();
      for (const [currency, month, rate] of RATES) byMonth.set(month.slice(0, 7), { ...byMonth.get(month.slice(0, 7)), [currency]: rate });
      const inApp = (currency: string, rows: Priced[]) => rows.map((row) => ({ m: row.month, price: inNaira({ ...row, currency }, byMonth) })).reverse();
      expect(await inDatabase(SESAME)).toEqual(inApp("EUR", euros));
      expect(await inDatabase(SOYA)).toEqual(inApp("USD", dollars));
      expect((await inDatabase(SESAME)).slice(1)).toEqual([{ m: "2026-10", price: 1_785_081.53 }, { m: "2026-09", price: 2_006_299.25 }]);
    });
    it("leaves out a month without a rate, and one whose figure isn't on display", async () => {
      await rates([["NGN", "2026-09-01", 1567.85]]);
      await sesame(FELL);
      await soya([{ month: "2026-09", price: 450 }]); // no dollar rate
      expect((await inDatabase(SESAME)).map((row) => row.m)).toEqual(["2026-09"]);
      expect(await inDatabase(SOYA)).toEqual([]);
      await rates();
      await sesame([{ month: "2026-11", price: 90_000, implausible: true }], "2027-01-16T10:00:00Z");
      expect((await inDatabase(SESAME)).map((row) => row.m)).toEqual(["2026-10", "2026-09"]);
    });
    it("uses the same benchmark for each commodity as the app", async () => {
      for (const commodity of [...COMMODITIES, " SESAME ", "Lithium ore", "Cocoa"]) {
        const [{ series }] = await db.as<{ series: string | null }>("postgres", "select private.benchmark_series($1) series", [commodity]);
        const app = benchmarkFor(commodity);
        expect(series, commodity).toBe(app ? seriesCode(app) : null);
      }
    });
  });

  describe("price alerts", () => {
    it("one is raised when the reference has fallen by more than the threshold since the deal was priced", async () => {
      await rates();
      await sesame(FELL);
      const [alert] = await priceAlerts();
      expect(alert).toMatchObject({ status: "open", title: "Market price fall", severity: "medium", auto_generated: true, is_verified: true, report_id: null, price_series: SESAME });
      expect(alert.detail).toBe("The reference price of sesame went from 2,006,299 naira per tonne in September 2026, when this deal was priced, to 1,785,082 in October 2026: a fall of 11.03%. This alert was raised because that exceeds the 10% threshold set for this transaction.");
      for (const who of ["investorA", "alpha"] as const) expect(await priceAlerts(TX.alpha, who), who).toHaveLength(1);
      expect(await priceAlerts(TX.alpha, "investorB")).toEqual([]);
      expect(await db.as("prudent", "select kind from public.risk_alerts where transaction_id = $1 and status = 'open' order by kind", [TX.alpha])).toEqual([{ kind: "price_fall" }, { kind: "shortfall" }]);
    });
    it("whichever comes first, the price or the rate", async () => {
      await sesame(FELL);
      expect(await priceAlerts()).toEqual([]);
      await rates();
      expect(await priceAlerts()).toHaveLength(1);
    });
    it("none for a smaller fall, a rise, exactly the threshold, or a commodity with nothing comparable", async () => {
      await rates([["NGN", "2026-09-01", 1500], ["NGN", "2026-10-01", 1500]]);
      await sesame([{ month: "2026-09", price: 1000 }, { month: "2026-10", price: 900 }]);
      expect(await priceAlerts()).toEqual([]);
      await sesame([{ month: "2026-10", price: 899.9 }], "2027-01-16T10:00:00Z");
      expect((await priceAlerts())[0].detail).toContain("a fall of 10.01%");
      expect(await priceAlerts(TX.meridian)).toEqual([]);
    });
    it("a slight breach is never shown as the threshold itself", async () => {
      await rates([["NGN", "2026-09-01", 1500], ["NGN", "2026-10-01", 1500]]);
      await sesame([{ month: "2026-09", price: 1000 }, { month: "2026-10", price: 899.99 }]);
      expect((await priceAlerts())[0].detail).toContain("a fall of 10.001%");
    });
    it("the one open alert follows the market, and closes saying why when it recovers", async () => {
      await rates([...RATES, ["NGN", "2026-12-01", 1493.6]]);
      await sesame(FELL);
      await sesame([{ month: "2026-11", price: 1100 }], "2027-01-16T10:00:00Z");
      expect(await priceAlerts()).toMatchObject([{ status: "open", detail: expect.stringContaining("to 1,681,405 in November 2026: a fall of 16.19%") }]);
      await sesame([{ month: "2026-12", price: 1300 }], "2027-02-16T10:00:00Z");
      expect(await priceAlerts()).toMatchObject([{ status: "mitigated", resolution: "The reference price of sesame went from 2,006,299 naira per tonne in September 2026, when this deal was priced, to 1,941,680 in December 2026, a fall of 3.22%, which is within the 10% threshold." }]);
    });
    it("answers to a change of threshold, and says so", async () => {
      await rates();
      await sesame(FELL);
      await set("price_alert_pct = 15");
      expect(await priceAlerts()).toMatchObject([{ status: "mitigated", resolution: expect.stringMatching(/^The alert threshold was changed from 10% to 15%\. .* a fall of 11\.03%, which is within the 15% threshold\.$/) }]);
      await set("price_alert_pct = 5");
      expect((await priceAlerts()).map((alert) => alert.status)).toEqual(["mitigated", "open"]);
      await set("priced_on = '2026-10-20'"); // priced after the fall
      expect((await priceAlerts())[1]).toMatchObject({ status: "mitigated", resolution: "The latest reference price of sesame is the one for October 2026, when this deal was priced, so there is no fall to measure." });
    });
    it("closes when a figure it rests on is withdrawn, and comes back when it is", async () => {
      await rates();
      await sesame(FELL);
      const [{ id }] = await db.as<{ id: string }>("prudent", "select id from public.commodity_prices where series_code = $1 and observed_at = '2026-09-01T00:00:00Z'", [SESAME]);
      const withdraw = (off: boolean) => db.as("service_role", "select public.set_price_withdrawn($1, $2, $3, 'Being checked')", [USERS.prudent, id, off]);
      await withdraw(true);
      expect(await priceAlerts()).toMatchObject([{ status: "mitigated", resolution: "There is no longer a reference price to compare with, so this can't be measured." }]);
      await withdraw(false);
      expect((await priceAlerts()).map((alert) => alert.status)).toEqual(["mitigated", "open"]);
    });
    it("waits until the month the deal was priced in is published", async () => {
      await rates();
      await set("priced_on = '2026-11-20'");
      await sesame(FELL);
      expect(await priceAlerts()).toEqual([]);
    });
    it("nobody can write, close or reword one, and its prices can't be removed from under it", async () => {
      await rates();
      await sesame(FELL);
      for (const who of ["prudent", "investorA", "service_role"] as const) await expect(db.as(who, "update public.risk_alerts set status = 'mitigated'"), who).rejects.toThrow(/permission denied/);
      await expect(db.as("postgres", "update public.risk_alerts set latest_price = 2000000 where kind = 'price_fall'")).rejects.toThrow(/alert_shows_its_figures/);
      await expect(db.as("postgres", "update public.risk_alerts set kind = 'other'")).rejects.toThrow(/alert_shows_its_figures/);
      await expect(set("purchase_price = null, selling_price = null, other_costs = null, priced_on = null")).rejects.toThrow(/cannot be removed while a price alert is open/);
    });
    it("moves no money and no volume, and leaves the shortfall alert as it was", async () => {
      const others = () => Promise.all([
        db.as("postgres", "select id, public.outstanding_principal(t), actual_volume, verified_report_id from public.transactions t order by id"),
        db.as("postgres", "select * from public.risk_alerts where kind = 'shortfall' order by id"), db.as("postgres", "select * from public.repayments order by id"),
      ]);
      const before = await others();
      await rates();
      await sesame(FELL);
      expect(await others()).toEqual(before);
      await publishVolume(db, 95); // and the other way round
      expect(await priceAlerts()).toMatchObject([{ status: "open" }]);
    });
  });

  describe("agreed prices", () => {
    it("are Prudent's to change, all four together, and both parties can read them", async () => {
      expect(await set("purchase_price = 950000, selling_price = 1400000, other_costs = 0, priced_on = '2026-09-20'")).toBe(1);
      for (const who of ["investorA", "alpha"] as const) {
        expect(await db.as(who, "select purchase_price::int p from public.transactions where id = $1", [TX.alpha]), who).toEqual([{ p: 950_000 }]);
        expect(await db.affected(who, "update public.transactions set selling_price = 1").catch(() => 0), who).toBe(0);
      }
      for (const change of ["selling_price = null", "purchase_price = 0", "other_costs = -1", "selling_price = 'NaN'", "price_alert_pct = 101", "price_alert_pct = -1"]) await expect(set(change), change).rejects.toThrow(/check constraint/);
      const [{ metadata }] = await db.as<{ metadata: unknown }>("prudent", "select metadata from public.audit_log where entity_id = $1 and action = 'transactions.updated' and metadata ? 'priced_on' order by created_at desc, id limit 1", [TX.alpha]);
      expect(metadata).toMatchObject({ purchase_price: { from: 940000, to: 950000 }, priced_on: { from: "2026-09-15", to: "2026-09-20" } });
    });
  });
});
