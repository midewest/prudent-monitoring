import { priceExposure, saleEstimate } from "@/lib/calculations";
import { freshness, type Freshness } from "./freshness";
import { tonnesPer } from "./naira";
import { benchmarkFor, SOURCES, type Reference } from "./references";

/** A reference price in naira. Months are written 2026-10. */
export type MonthPrice = { month: string; price: number };
/** One commodity's benchmark in naira per tonne, newest month first. Null if it couldn't be read just now. */
export type Market = MonthPrice[] | null;
/** Each commodity's benchmark, by its name in lower case. */
export type Markets = Map<string, Market>;
export const marketFor = (markets: Markets, commodity: string) => markets.get(commodity.trim().toLowerCase());

export type DealMarket =
  /** no-benchmark: nothing comparable is published. no-weight: the goods are counted in a unit with no fixed weight. */
  | { status: "no-benchmark" | "no-weight" | "unavailable" }
  | {
    status: "ok"; reference: Reference; freshness: Freshness;
    /** The latest reference price, per unit of this deal's goods. */
    latest: MonthPrice;
    /** The same for the month the deal was priced, and how far it has moved since, in per cent. Null until that month is published. */
    base: MonthPrice | null; movePct: number | null;
  };

const kobo = (amount: number) => Math.round(amount * 100) / 100;

/** What the market says about one deal's goods. The database makes the same comparison to raise price alerts. */
export function dealMarket(deal: { commodity: string; unit: string; pricedOn: string | null }, market: Market | undefined, now: Date): DealMarket {
  const reference = benchmarkFor(deal.commodity), tonnes = tonnesPer(deal.unit);
  if (!reference) return { status: "no-benchmark" };
  if (tonnes === null) return { status: "no-weight" };
  const latest = market?.[0], base = market?.find(({ month }) => month === deal.pricedOn?.slice(0, 7));
  if (!latest) return { status: "unavailable" };
  const perUnit = ({ month, price }: MonthPrice) => ({ month, price: kobo(price * tonnes) });
  return {
    status: "ok", reference, freshness: freshness(latest.month, now, SOURCES[reference.source].publishedAfterDays),
    latest: perUnit(latest), base: base ? perUnit(base) : null, movePct: base ? (latest.price / base.price - 1) * 100 : null,
  };
}

/** The change over the last `months`, in per cent. Null if either end is missing: a nearer month would answer a different question. */
export function changeOver(market: Market | undefined, months: number): number | null {
  const latest = market?.[0];
  if (!market || !latest) return null;
  const [year, month] = latest.month.split("-").map(Number);
  const then = new Date(Date.UTC(year, month - 1 - months, 1)).toISOString().slice(0, 7);
  const before = market.find((entry) => entry.month === then);
  return before ? (latest.price / before.price - 1) * 100 : null;
}

type Deal = {
  commodity: string; unit: string; outstanding: number; expectedVolume: number | null; verifiedVolume: number | null;
  prices: { purchase: number; selling: number; otherCosts: number; pricedOn: string } | null;
};

/** What one deal should earn, at the price it was planned on and at the market's. Null until its prices are recorded. */
export function dealEstimate(deal: Deal, market: DealMarket) {
  if (!deal.prices) return null;
  const { purchase, selling, otherCosts } = deal.prices;
  // Goods that have been verified, or what was expected until some have been.
  const volume = deal.verifiedVolume ?? deal.expectedVolume;
  const at = (price: number) => saleEstimate({ volume: volume ?? 1, price, purchase, otherCosts });
  return {
    /** Null if the goods were never measured, so the figures are for one unit. */
    volume, verified: deal.verifiedVolume !== null,
    planned: at(selling), market: market.status === "ok" ? at(market.latest.price) : null,
  };
}

/** Outstanding principal by commodity, largest first, with the verified goods behind it at the market's price. */
export function commodityExposure(deals: Deal[], markets: Markets, now: Date) {
  const total = deals.reduce((sum, deal) => sum + deal.outstanding, 0);
  return [...Map.groupBy(deals.filter((deal) => deal.outstanding > 0), (deal) => deal.commodity.trim().toLowerCase()).values()]
    .map((group) => {
      const [{ commodity }] = group, market = marketFor(markets, commodity);
      const outstanding = kobo(group.reduce((sum, deal) => sum + deal.outstanding, 0));
      const values = group.map((deal) => {
        const found = dealMarket({ ...deal, pricedOn: null }, market, now);
        return found.status === "ok" && deal.verifiedVolume !== null ? priceExposure({ volume: deal.verifiedVolume, price: found.latest.price, outstanding: deal.outstanding }).value : null;
      });
      // One deal that can't be valued would make the total look smaller than it is, so then there is none.
      const value = values.every((v) => v !== null) ? kobo(values.reduce((sum, v) => sum + v, 0)) : null;
      return {
        commodity, count: group.length, outstanding, share: (outstanding / total) * 100,
        /** Nothing is published to value these goods with, whatever is verified. */
        comparable: benchmarkFor(commodity) !== undefined,
        value, cover: value === null ? null : value / outstanding, change: changeOver(market, 6),
      };
    })
    .toSorted((a, b) => b.outstanding - a.outstanding);
}
