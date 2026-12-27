import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { fetchImf, IMF_URL, readImf } from "./imf";
import { fetchRates, ratesUrl, readRates } from "./rates";

/** The IMF's real answer to the app's request on 26 December 2026, and the European Commission's. */
const XML = readFileSync("src/test/fixtures/imf-2026-12-11.xml", "utf8");
const NGN = readFileSync("src/test/fixtures/inforeuro-ngn-2026-12.json", "utf8"), USD = readFileSync("src/test/fixtures/inforeuro-usd-2026-12.json", "utf8");
const good = (xml: string) => { const answer = readImf(xml); if (!answer.ok) throw new Error(answer.reason); return answer; };

describe("the IMF's real answer", () => {
  const { observations, problems, publishedAt } = good(XML);
  it("is asked for with exactly the request that was verified", () => {
    expect(IMF_URL).toBe("https://api.imf.org/external/sdmx/2.1/data/IMF.RES,PCPS/G001.PSOYB.USD.M?startPeriod=2024-01");
  });
  it("gives 35 months of world soybean prices in US dollars, none of them flagged", () => {
    expect([observations.length, observations[0].month, observations.at(-1)?.month, problems]).toEqual([35, "2024-01-01", "2026-11-01", []]);
    expect(publishedAt).toMatch(/^2026-12-11T/);
    expect(observations.at(-1)).toMatchObject({ commodity: "Soybeans", series_code: "IMF.RES,PCPS:G001.PSOYB.USD.M", quoted_price: expect.closeTo(445.17, 1), change_pct: expect.closeTo(-2.98, 1), implausible: false, unusual_move: false });
    expect(observations.filter((o) => o.implausible || o.unusual_move)).toEqual([]);
    for (const o of observations) expect(o).not.toHaveProperty("trade_value");
  });
});

describe("an IMF answer that isn't what was asked for", () => {
  it.each<[string, (xml: string) => string]>([
    ["a web page", () => "<html></html>"], ["nothing", () => ""], ["another publisher", (x) => x.replace('PUBLISHER="IMF"', 'PUBLISHER="Someone"')],
    ["another dataset", (x) => x.replaceAll("IMF.RES_PCPS_", "IMF.RES_OTHER_")], ["no release date", (x) => x.replace(/UPDATE_DATE="[^"]*"/, "")],
    ["another country", (x) => x.replace('COUNTRY="G001"', 'COUNTRY="NG"')], ["an index instead of dollars", (x) => x.replace('DATA_TRANSFORMATION="USD"', 'DATA_TRANSFORMATION="INDEX"')],
    ["figures in thousands", (x) => x.replace('SCALE="0"', 'SCALE="3"')], ["another commodity", (x) => x.replace('INDICATOR="PSOYB"', 'INDICATOR="PMAIZMT"')],
    ["no figures", (x) => x.replace(/<Obs\s[^>]*\/>/g, "")],
  ])("is refused: %s", (_, change) => {
    expect(change(XML)).not.toBe(XML);
    expect(readImf(change(XML))).toMatchObject({ ok: false, failure: "invalid", reason: expect.stringMatching(/\w/) });
  });
  it.each<[string, (xml: string) => string, RegExp]>([
    ["a price of zero", (x) => x.replace(/OBS_VALUE="445\.17\d*"/, 'OBS_VALUE="0"'), /price above zero/], ["no price", (x) => x.replace(/OBS_VALUE="445\.17\d*"/, 'OBS_VALUE=""'), /price above zero/],
    ["a month that hasn't ended", (x) => x.replace("2026-M11", "2026-M12"), /hadn't ended/], ["a month it can't read", (x) => x.replace("2026-M11", "2026-Q4"), /can't read/],
  ])("leaves out only the month with %s, and says so", (_, change, why) => {
    const { observations, problems } = good(change(XML));
    expect(observations).toHaveLength(34);
    expect(problems).toEqual([expect.objectContaining({ commodity: "Soybeans", problem: expect.stringMatching(why) })]);
  });
  it("holds a price outside the plausible range, and flags a large move", () => {
    const { observations } = good(XML.replace(/OBS_VALUE="445\.17\d*"/, 'OBS_VALUE="44517"'));
    expect(observations.at(-1)).toMatchObject({ implausible: true, unusual_move: true });
  });
  it("names the IMF when it can't be reached", async () => {
    expect(await fetchImf(vi.fn<typeof fetch>(async () => { throw new TypeError("x"); }), 0)).toEqual({ ok: false, failure: "unavailable", reason: "We couldn't reach the IMF." });
    expect(await fetchImf(vi.fn<typeof fetch>(async () => new Response("", { status: 400 })), 0)).toMatchObject({ reason: "The IMF answered with error 400." });
  });
});

describe("the exchange rates", () => {
  const rows = (change: (row: Record<string, unknown>, i: number) => Record<string, unknown>) => (JSON.parse(NGN) as Record<string, unknown>[]).map(change);
  it("gives a rate for every month since January 2024 in both currencies, and nothing older", async () => {
    const answer = await fetchRates(vi.fn<typeof fetch>(async (url) => new Response(String(url).includes("NGN") ? NGN : USD)), 0);
    if (!answer.ok) throw new Error(answer.reason);
    expect([answer.rates.length, answer.problems]).toEqual([72, []]);
    expect(answer.rates.filter((rate) => rate.month === "2026-10-01")).toEqual([{ currency: "NGN", month: "2026-10-01", per_euro: 1528.15 }, { currency: "USD", month: "2026-10-01", per_euro: 1.1355 }]);
    expect(answer.rates.map((rate) => rate.month).toSorted()[0]).toBe("2024-01-01");
  });
  it.each<[string, unknown]>([["not a list", {}], ["an error page", null], ["another currency", JSON.parse(USD)], ["no rates at all", []], ["two rates for a month", rows((row, i) => (i === 1 ? { ...row, dateStart: "01/12/2026" } : row))]])("refuses %s", (_, body) => {
    expect(readRates("NGN", body)).toMatchObject({ ok: false, failure: "invalid" });
  });
  it.each<[string, Record<string, unknown>]>([["an unbelievable rate", { amount: 14.9 }], ["text", { amount: "1493.6" }], ["a rate against the dollar", { refCurrencyIso: "USD" }], ["a date it can't read", { dateStart: "2026-12" }]])("leaves out only the month with %s", (_, wrong) => {
    const answer = readRates("NGN", rows((row, i) => (i === 0 ? { ...row, ...wrong } : row)));
    expect(answer).toMatchObject({ ok: true, rates: expect.objectContaining({ length: 35 }), problems: [{ commodity: "NGN" }] });
  });
  it("saves neither currency if either fails: one without the other can't price everything", async () => {
    const answer = await fetchRates(vi.fn<typeof fetch>(async (url) => (String(url) === ratesUrl("USD") ? new Response("", { status: 404 }) : new Response(NGN))), 0);
    expect(answer).toEqual({ ok: false, failure: "unavailable", reason: "The European Commission answered with error 404." });
  });
});
