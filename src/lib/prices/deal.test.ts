import { describe, expect, it } from "vitest";
import { gapPct, priceExposure, saleEstimate } from "../calculations";
import { changeOver, commodityExposure, dealEstimate, dealMarket, type Markets } from "./deal";
import { inNaira, tonnesPer } from "./naira";

const NOW = new Date("2026-12-26T12:00:00Z");
const SESAME = [{ month: "2026-10", price: 1_800_000 }, { month: "2026-09", price: 2_000_000 }, { month: "2026-04", price: 1_500_000 }];
const markets: Markets = new Map([["sesame", SESAME], ["soybeans", [{ month: "2026-11", price: 600_000 }]]]);
const deal = (over = {}) => ({
  commodity: "Sesame", unit: "MT", outstanding: 80_000_000, expectedVolume: 100, verifiedVolume: 80,
  prices: { purchase: 940_000, selling: 1_350_000, otherCosts: 60_000, pricedOn: "2026-09-15" }, ...over,
});

describe("what a sale should earn", () => {
  it("is sales less goods and other costs, with the margin on sales", () => {
    expect(saleEstimate({ volume: 80, price: 1_350_000, purchase: 940_000, otherCosts: 60_000 })).toEqual({ sales: 108_000_000, costs: 80_000_000, profit: 28_000_000, marginPct: expect.closeTo(25.926, 3) });
  });
  it("can be a loss, and nothing sold has no margin", () => {
    expect(saleEstimate({ volume: 10, price: 900, purchase: 1_000, otherCosts: 50 })).toMatchObject({ profit: -1_500, marginPct: expect.closeTo(-16.667, 3) });
    expect(saleEstimate({ volume: 0, price: 900, purchase: 1_000, otherCosts: 50 })).toEqual({ sales: 0, costs: 0, profit: 0, marginPct: null });
  });
  it("adds up to the kobo", () => {
    expect(saleEstimate({ volume: 0.3, price: 0.1, purchase: 0.1, otherCosts: 0 })).toMatchObject({ sales: 0.03, costs: 0.03, profit: 0 });
  });
});

describe("the principal against the goods", () => {
  it("gives their value, how much of the principal it covers, and how far the price can fall", () => {
    expect(priceExposure({ volume: 80, price: 1_800_000, outstanding: 80_000_000 })).toEqual({ value: 144_000_000, cover: 1.8, fallPct: expect.closeTo(44.444, 3) });
  });
  it("is negative when they are already worth less, and has no answer once repaid or with no goods", () => {
    expect(priceExposure({ volume: 10, price: 100, outstanding: 2_000 })).toMatchObject({ cover: 0.5, fallPct: -100 });
    expect(priceExposure({ volume: 10, price: 100, outstanding: 0 })).toEqual({ value: 1_000, cover: null, fallPct: null });
    expect(priceExposure({ volume: 0, price: 100, outstanding: 5 })).toEqual({ value: 0, cover: 0, fallPct: null });
  });
  it("compares two prices either way", () => expect([gapPct(150, 100), gapPct(75, 100)]).toEqual([50, -25]));
});

describe("a reference in naira", () => {
  const rates = new Map([["2026-10", { NGN: 1_500, USD: 1.2 }], ["2026-11", { NGN: 1_500 }]]);
  it("uses the rate for its own month, and none if that month has no rate", () => {
    expect(inNaira({ price: 1_000, currency: "EUR", month: "2026-10" }, rates)).toBe(1_500_000);
    expect(inNaira({ price: 1_000, currency: "USD", month: "2026-10" }, rates)).toBe(1_250_000);
    expect(inNaira({ price: 1_000, currency: "USD", month: "2026-11" }, rates)).toBeNull();
    expect(inNaira({ price: 1_000, currency: "EUR", month: "2026-12" }, rates)).toBeNull();
    expect(inNaira({ price: 1_000, currency: "GBP", month: "2026-10" }, rates)).toBeNull();
  });
  it("knows which units have a fixed weight", () => {
    expect(["MT", " t ", "Tonnes", "kg", "Bags", "litres", ""].map(tonnesPer)).toEqual([1, 1, 1, 0.001, null, null, null]);
  });
});

describe("one deal against the market", () => {
  it("gives the latest price, the one when it was priced, and the move between them", () => {
    expect(dealMarket({ commodity: "Sesame", unit: "MT", pricedOn: "2026-09-15" }, SESAME, NOW)).toMatchObject({ status: "ok", latest: { month: "2026-10", price: 1_800_000 }, base: { month: "2026-09", price: 2_000_000 }, movePct: expect.closeTo(-10, 6), freshness: "current" });
  });
  it("is per unit of the deal's own goods", () => {
    expect(dealMarket({ commodity: "sesame", unit: "KG", pricedOn: null }, SESAME, NOW)).toMatchObject({ latest: { price: 1_800 }, base: null, movePct: null });
  });
  it.each([["no-benchmark", { commodity: "Lithium" }, SESAME], ["no-benchmark", { commodity: "Cocoa" }, undefined], ["no-weight", { unit: "Bags" }, SESAME], ["unavailable", {}, null], ["unavailable", {}, []]])("says %s rather than guess", (status, over, market) => {
    expect(dealMarket({ commodity: "Sesame", unit: "MT", pricedOn: "2026-09-15", ...over }, market, NOW)).toEqual({ status });
  });
  it("estimates on the verified goods, or the expected ones until some are, or one unit", () => {
    const at = (over = {}) => { const d = deal(over); return dealEstimate(d, dealMarket({ ...d, pricedOn: d.prices?.pricedOn ?? null }, SESAME, NOW)); };
    expect(at()).toMatchObject({ volume: 80, verified: true, planned: { profit: 28_000_000 }, market: { profit: 64_000_000 } });
    expect(at({ verifiedVolume: null })).toMatchObject({ volume: 100, verified: false, planned: { profit: 35_000_000 } });
    expect(at({ verifiedVolume: 0 })).toMatchObject({ volume: 0, verified: true, planned: { profit: 0 } });
    expect(at({ verifiedVolume: null, expectedVolume: null })).toMatchObject({ volume: null, planned: { profit: 350_000 } });
    expect(at({ commodity: "Lithium" })).toMatchObject({ market: null });
    expect(at({ prices: null })).toBeNull();
  });
});

describe("a portfolio by commodity", () => {
  it("adds up each commodity, largest first, and leaves out what is repaid", () => {
    const rows = commodityExposure([deal(), deal({ outstanding: 20_000_000, verifiedVolume: 10, commodity: "SESAME " }), deal({ commodity: "Soybeans", outstanding: 100_000_000, verifiedVolume: 50 }), deal({ commodity: "Lithium", outstanding: 0 })], markets, NOW);
    expect(rows).toEqual([
      { commodity: "Sesame", count: 2, outstanding: 100_000_000, share: 50, comparable: true, value: 162_000_000, cover: 1.62, change: expect.closeTo(20, 6) },
      { commodity: "Soybeans", count: 1, outstanding: 100_000_000, share: 50, comparable: true, value: 30_000_000, cover: 0.3, change: null },
    ]);
  });
  it("gives no value if any deal behind it can't be valued, instead of one that is too small", () => {
    expect(commodityExposure([deal(), deal({ verifiedVolume: null })], markets, NOW)).toMatchObject([{ value: null, cover: null }]);
    expect(commodityExposure([deal({ commodity: "Lithium" })], markets, NOW)).toMatchObject([{ comparable: false, value: null, change: null }]);
    expect(commodityExposure([deal({ outstanding: 0 })], markets, NOW)).toEqual([]);
  });
  it("measures a change over exactly the months asked for", () => {
    expect(changeOver(SESAME, 1)).toBeCloseTo(-10, 6);
    expect(changeOver(SESAME, 6)).toBeCloseTo(20, 6);
    for (const [market, months] of [[SESAME, 3], [[], 1], [null, 1], [undefined, 1]] as const) expect(changeOver(market && [...market], months)).toBeNull();
    expect(changeOver([{ month: "2027-01", price: 3 }, { month: "2026-12", price: 2 }], 1)).toBeCloseTo(50, 6);
  });
});
