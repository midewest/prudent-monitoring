import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { fetchReferences, readAnswer, REQUEST_URL } from "./eurostat";
import * as age from "./freshness";
import type { Observation } from "./observation";
import { benchmarkFor, EUROSTAT, REFERENCES, referencesFor, SOURCES } from "./references";

/** Eurostat's real answer to the app's request on 24 December 2026. */
const REAL = readFileSync("src/test/fixtures/eurostat-2026-12-16.json", "utf8");
type Body = {
  value: Record<string, unknown>; id: string[]; size: number[]; updated: string; class: string; source: string; extension: { id: string };
  dimension: Record<string, { category: { index: Record<string, number>; label: Record<string, string> } }>;
};
const real = (change: (body: Body) => void = () => {}) => { const body = JSON.parse(REAL) as Body; change(body); return body; };
/** Where Eurostat keeps one figure. Worked out by hand from the answer's own index. */
const at = (body: Body, product: string, partner: string, indicator: string, month: string) => {
  const place = (key: string, code: string) => body.dimension[key].category.index[code];
  const [partners, products, months] = [body.size[2], body.size[3], body.size[6]];
  expect(partners * products * 2 * months).toBe(body.size.reduce((a, b) => a * b, 1));
  return String(((place("partner", partner) * products + place("product", product)) * 2 + place("indicators", indicator)) * months + place("time", month));
};
const [VALUE, QUANTITY] = ["VALUE_IN_EUROS", "QUANTITY_IN_100KG"];
const read = (body: unknown) => { const answer = readAnswer(body); if (!answer.ok) throw new Error(answer.reason); return answer; };
const of = (observations: Observation[], commodity: string, month: string) => observations.find((o) => o.commodity === commodity && o.month === `${month}-01`);
const perTonne = (o?: Observation) => (o && "trade_value" in o ? o.trade_value / (o.trade_quantity / 10) : undefined);

describe("the request", () => {
  it("is exactly the one that was verified", () => {
    expect(REQUEST_URL).toBe("https://ec.europa.eu/eurostat/api/comext/dissemination/statistics/1.0/data/DS-045409?format=JSON&freq=M&reporter=EU27_2020"
      + "&partner=NG&partner=EXT_EU27_2020&product=120740&product=1201&product=283691&flow=1&indicators=VALUE_IN_EUROS&indicators=QUANTITY_IN_100KG&sinceTimePeriod=2024-01");
  });
  it("matches each commodity to its product and origin", () => {
    expect(EUROSTAT.map((r) => [r.commodity, r.product, r.partner])).toEqual([
      ["Sesame", "120740", "NG"], ["Soybeans", "1201", "EXT_EU27_2020"], ["Lithium", "283691", "EXT_EU27_2020"],
    ]);
  });
  it("gives a reference only to the exact commodity", () => {
    expect(referencesFor(" soybeans ").map((r) => r.source)).toEqual(["imf", "eurostat"]);
    for (const other of ["Lithium ore", "Spodumene", "Sesame oil", "Soybean", "Cocoa", ""]) expect(referencesFor(other), other).toEqual([]);
  });
  it("compares a deal with one reference at most, and never one for a different product", () => {
    for (const commodity of new Set(REFERENCES.map((r) => r.commodity))) expect(referencesFor(commodity).filter((r) => r.benchmark).length, commodity).toBeLessThan(2);
    expect(REFERENCES.filter((r) => r.benchmark && r.notComparable)).toEqual([]);
    expect(benchmarkFor("Lithium")).toBeUndefined();
  });
});

describe("what each reference says about itself", () => {
  const [sesame, soybeans, lithium] = EUROSTAT;
  it("labels sesame, soybeans and lithium as agreed", () => {
    expect(sesame.description).toBe("Nigerian-origin sesame: EU import unit value, not a Nigerian domestic market price.");
    expect(soybeans.description).toMatch(/outside the EU, not a Nigerian-origin price/);
    expect(lithium.description).toMatch(/^Lithium carbonate:/);
    expect(lithium.notComparable).toMatch(/Not comparable with lithium ore or spodumene.*Never use this figure as a valuation benchmark/);
  });
});

describe("Eurostat's real answer", () => {
  const { observations, problems, publishedAt } = read(real());
  it("gives 34 months of each reference, and leaves out months with no figures yet", () => {
    expect(problems).toEqual([]);
    expect(publishedAt).toBe("2026-12-16T10:00:00.000Z");
    for (const { commodity } of EUROSTAT) {
      const months = observations.filter((o) => o.commodity === commodity).map((o) => o.month);
      expect([months.length, months[0], months.at(-1)], commodity).toEqual([34, "2024-01-01", "2026-10-01"]);
    }
  });
  it.each([
    ["Sesame", "DS-045409:M.EU27_2020.NG.120740.1", 1_404_935, 12_027.19, 1168.1324],
    ["Soybeans", "DS-045409:M.EU27_2020.EXT_EU27_2020.1201.1", 438_169_794, 9_198_418.56, 476.3534],
    ["Lithium", "DS-045409:M.EU27_2020.EXT_EU27_2020.283691.1", 15_665_799, 9_471.44, 16_540.0393],
  ])("%s: the right figures, in euros per tonne", (commodity, series, value, quantity, price) => {
    const latest = of(observations, commodity, "2026-10");
    expect(latest).toMatchObject({ series_code: series, trade_value: value, trade_quantity: quantity });
    expect(perTonne(latest)).toBeCloseTo(price, 4); // 10 units of 100 kg to the tonne
  });
  it("flags lithium's 91.8% rise in April 2025 without holding it back", () => {
    expect(of(observations, "Lithium", "2025-04")).toMatchObject({ change_pct: expect.closeTo(91.8, 1), unusual_move: true, implausible: false });
  });
  it("flags falls as well as rises, and nothing else in three years", () => {
    expect(observations.filter((o) => o.unusual_move).map((o) => `${o.commodity} ${o.month} ${Math.trunc(o.change_pct!)}`)).toEqual([
      "Lithium 2025-04-01 91", "Lithium 2025-05-01 -57", "Lithium 2025-11-01 42", "Lithium 2026-04-01 46", "Lithium 2026-09-01 45",
    ]);
    expect(observations.filter((o) => o.implausible)).toEqual([]);
    expect(of(observations, "Lithium", "2024-01")).toMatchObject({ change_pct: null, unusual_move: false });
  });
});

describe("the two checks", () => {
  const sesame = (change: (price: number, body: Body) => void) => read(real((body) => change(0, body))).observations;
  /** Sets sesame's price in one month by changing its published value, keeping the published weight. */
  const setPrice = (body: Body, month: string, price: number) => {
    body.value[at(body, "120740", "NG", QUANTITY, month)] = 10;
    body.value[at(body, "120740", "NG", VALUE, month)] = price;
  };
  const flags = (o?: Observation) => o && { implausible: o.implausible, unusual_move: o.unusual_move };

  it("are independent: a figure can fail either, both or neither", () => {
    const seen = sesame((_, body) => { setPrice(body, "2026-08", 1_000); setPrice(body, "2026-09", 100_000); setPrice(body, "2026-10", 101_000); });
    expect(flags(of(seen, "Sesame", "2026-08"))).toEqual({ implausible: false, unusual_move: expect.any(Boolean) });
    expect(flags(of(seen, "Sesame", "2026-09"))).toEqual({ implausible: true, unusual_move: true });
    expect(flags(of(seen, "Sesame", "2026-10"))).toEqual({ implausible: true, unusual_move: false });
  });
  it("keep a held figure exactly as published", () => {
    const seen = sesame((_, body) => setPrice(body, "2026-10", 100_000));
    expect(of(seen, "Sesame", "2026-10")).toMatchObject({ trade_value: 100_000, trade_quantity: 10, implausible: true });
  });
  it.each([[249.99, true], [250, false], [9_000, false], [9_000.01, true]])("holds sesame at €%d per tonne: %s", (price, held) => {
    expect(of(sesame((_, body) => setPrice(body, "2026-10", price)), "Sesame", "2026-10")?.implausible).toBe(held);
  });
  it.each([[1_300, false], [1_300.2, true], [700, false], [699.8, true]])("flags a move from €1,000 to €%d: %s", (price, flagged) => {
    const seen = sesame((_, body) => { setPrice(body, "2026-09", 1_000); setPrice(body, "2026-10", price); });
    expect(of(seen, "Sesame", "2026-10")?.unusual_move).toBe(flagged);
  });
  it("compare with the last figure there is when a month is missing", () => {
    const seen = sesame((_, body) => {
      setPrice(body, "2026-08", 1_000); setPrice(body, "2026-10", 2_000);
      for (const indicator of [VALUE, QUANTITY]) delete body.value[at(body, "120740", "NG", indicator, "2026-09")];
    });
    expect(of(seen, "Sesame", "2026-09")).toBeUndefined();
    expect(of(seen, "Sesame", "2026-10")).toMatchObject({ change_pct: 100, unusual_move: true });
  });
});

describe("missing or damaged figures", () => {
  it.each([["no weight", QUANTITY, undefined], ["no value", VALUE, undefined], ["a zero weight", QUANTITY, 0], ["a negative value", VALUE, -5], ["text", VALUE, "1404935"], ["null", QUANTITY, null]])(
    "%s costs only that month, and is reported", (_, indicator, bad) => {
      const { observations, problems } = read(real((body) => { body.value[at(body, "120740", "NG", indicator, "2026-10")] = bad; if (bad === undefined) delete body.value[at(body, "120740", "NG", indicator, "2026-10")]; }));
      expect(of(observations, "Sesame", "2026-10")).toBeUndefined();
      expect(of(observations, "Sesame", "2026-09")).toBeDefined();
      expect(of(observations, "Soybeans", "2026-10")).toBeDefined();
      expect(problems).toEqual([{ commodity: "Sesame", month: "2026-10", problem: "doesn't have both a value and a weight above zero" }]);
    });
  it("a product with no figures, as 120100 has, is reported and never filled in", () => {
    const { observations, problems } = read(real((body) => {
      for (const month of Object.keys(body.dimension.time.category.index)) for (const i of [VALUE, QUANTITY]) delete body.value[at(body, "1201", "EXT_EU27_2020", i, month)];
    }));
    expect(observations.some((o) => o.commodity === "Soybeans")).toBe(false);
    expect(observations).toHaveLength(68);
    expect(problems).toEqual([{ commodity: "Soybeans", problem: "has no figures in the answer" }]);
  });
  it("a product under another name is refused", () => {
    const { observations, problems } = read(real((body) => { body.dimension.product.category.label["283691"] = "Lithium ores"; }));
    expect(observations.some((o) => o.commodity === "Lithium")).toBe(false);
    expect(problems).toEqual([{ commodity: "Lithium", problem: "wasn't in the answer under the name we expect" }]);
  });
  it("a month that hadn't ended when it was published is refused", () => {
    const { problems } = read(real((body) => { body.updated = "2026-10-20T11:00:00+0200"; }));
    expect(problems.map((p) => `${p.commodity} ${p.month}`)).toEqual(["Sesame 2026-10", "Soybeans 2026-10", "Lithium 2026-10"]);
  });
});

describe("an answer that isn't what was asked for", () => {
  it.each<[string, (body: Body) => void]>([
    ["no figures at all", (b) => { b.value = {}; }],
    ["another dataset", (b) => { b.extension.id = "DS-059341"; }],
    ["another source", (b) => { b.source = "OTHER"; }],
    ["exports", (b) => { b.dimension.flow.category.label["1"] = "EXPORT"; }],
    ["yearly figures", (b) => { b.dimension.freq.category.label.M = "Annual"; }],
    ["another weight unit", (b) => { b.dimension.indicators.category.label[QUANTITY] = "QUANTITY_IN_KG"; }],
    ["one country, not the EU", (b) => { b.dimension.reporter.category.index = { DE: 0 }; }],
    ["dimensions in another order", (b) => { b.id = b.id.toReversed(); }],
    ["a size that doesn't match", (b) => { b.size[6] = 35; }],
    ["two months in one place", (b) => { b.dimension.time.category.index["2024-02"] = 0; }],
    ["quarters", (b) => { const { index } = b.dimension.time.category; index["2024-Q1"] = index["2024-01"]; delete index["2024-01"]; }],
    ["no release date", (b) => { b.updated = "soon"; }],
  ])("is refused: %s", (_, change) => {
    expect(readAnswer(real(change))).toMatchObject({ ok: false, failure: "invalid", reason: expect.stringMatching(/\w/) });
  });
  it.each([[null], [[]], ["text"], [{}], [{ error: [{ status: 413, label: "ASYNCHRONOUS_RESPONSE" }] }]])("is refused: %j", (body) => {
    expect(readAnswer(body)).toMatchObject({ ok: false, failure: "invalid" });
  });
});

describe("asking Eurostat", () => {
  const ask = async (...answers: (Response | Error)[]) => {
    const get = vi.fn<typeof fetch>(async () => { const next = answers.shift(); if (next instanceof Response) return next; throw next; });
    return { answer: await fetchReferences(get, 0), calls: get.mock.calls };
  };
  const good = () => new Response(REAL), status = (code: number) => new Response("{}", { status: code });
  const late = () => Object.assign(new Error("late"), { name: "TimeoutError" });

  it("asks once when it works, with a time limit and no personal details", async () => {
    const { answer, calls } = await ask(good());
    expect(answer).toMatchObject({ ok: true, problems: [] });
    expect(calls).toEqual([[REQUEST_URL, { headers: { accept: "application/json" }, cache: "no-store", redirect: "error", signal: expect.any(AbortSignal) }]]);
  });
  it.each([["a dropped connection", new TypeError("fetch failed")], ["no answer in time", late()], ["a fault at their end", status(503)]])("tries once more after %s", async (_, first) => {
    const { answer, calls } = await ask(first, good());
    expect([answer.ok, calls.length]).toEqual([true, 2]);
  });
  it.each([
    ["never answers", [late(), late()], "Eurostat didn't answer in time.", 2],
    ["can't be reached", [new TypeError("x"), new TypeError("x")], "We couldn't reach Eurostat.", 2],
    ["keeps failing", [status(500), status(502)], "Eurostat answered with error 502.", 2],
    ["refuses the request", [status(413)], "Eurostat answered with error 413.", 1],
    ["limits requests", [status(429)], "Eurostat answered with error 429.", 1],
  ])("reports a failure when it %s", async (_, answers, reason, times) => {
    const { answer, calls } = await ask(...answers);
    expect(answer).toEqual({ ok: false, failure: "unavailable", reason });
    expect(calls).toHaveLength(times);
  });
  it.each([["a web page", "<html>Maintenance</html>"], ["half an answer", REAL.slice(0, 4_000)], ["nothing", ""], ["far too much", `"${"x".repeat(600_000)}"`]])("refuses %s", async (_, body) => {
    const { answer, calls } = await ask(new Response(body));
    expect(answer).toMatchObject({ ok: false, failure: "invalid" });
    expect(calls).toHaveLength(1);
  });
});

/** Eurostat publishes about 46 days after a month ends. With 30 days' grace, it is due by day 76. */
describe("how old a figure is", () => {
  const { publishedAfterDays } = SOURCES.eurostat;
  const expectedMonth = (now: Date) => age.expectedMonth(now, publishedAfterDays), freshness = (month: string, now: Date) => age.freshness(month, now, publishedAfterDays);
  const on = (day: string) => new Date(`${day}T12:00:00Z`);
  it("October 2026 ends on the 31st, was published on day 46, and is due by day 76, 15 January", () => {
    expect((Date.parse("2026-12-16") - Date.parse("2026-10-31")) / 86_400_000).toBe(46);
    expect((Date.parse("2027-01-15") - Date.parse("2026-10-31")) / 86_400_000).toBe(76);
    expect([expectedMonth(on("2027-01-14")), expectedMonth(on("2027-01-15"))]).toEqual(["2026-09", "2026-10"]);
  });
  it.each([
    ["2026-12-16", "current"], // October comes out, on time
    ["2026-12-31", "current"], // October is 15 days late, and September is still the normal figure
    ["2027-01-14", "current"], // October is 29 days late: the last day of the grace period
    ["2027-01-15", "older"], //   30 days late
    ["2027-02-13", "older"],
    ["2027-02-14", "stale"], //   November is due too
  ])("with September the latest saved, on %s it is %s", (day, expected) => expect(freshness("2026-09", on(day))).toBe(expected));
  it("a figure newer than expected is current", () => {
    expect(expectedMonth(on("2026-12-24"))).toBe("2026-09");
    for (const month of ["2026-10", "2026-11", "2027-01"]) expect(freshness(month, on("2026-12-24")), month).toBe("current");
  });
  it("counts across years, short months and leap days, and by the UTC day", () => {
    expect(freshness("2025-12", on("2026-12-24"))).toBe("stale");
    expect([expectedMonth(on("2027-05-14")), expectedMonth(on("2027-05-15"))]).toEqual(["2027-01", "2027-02"]); // 28 Feb + 76
    expect([expectedMonth(on("2028-05-14")), expectedMonth(on("2028-05-15"))]).toEqual(["2028-01", "2028-02"]); // 29 Feb + 76
    expect([expectedMonth(new Date("2027-01-14T23:59:59Z")), expectedMonth(new Date("2027-01-15T00:00:00Z"))]).toEqual(["2026-09", "2026-10"]);
  });
});
