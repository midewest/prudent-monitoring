import type { ReactNode } from "react";
import { Panel, Quiet } from "@/components/panel";
import { gapPct, priceExposure } from "@/lib/calculations";
import { formatChange, formatDate, formatEstimate, formatMonth, formatNaira, formatPercent, formatVolume } from "@/lib/format";
import { dealEstimate, dealMarket, type DealMarket, type Market } from "@/lib/prices/deal";
import type { Transaction } from "@/lib/transactions/data";

const rounded = (pct: number) => formatPercent(Math.abs(Math.round(pct * 10) / 10));
const against = (price: number, reference: number) => {
  const gap = gapPct(price, reference);
  return Math.abs(gap) < 0.05 ? "The same as the reference price" : `${rounded(gap)} ${gap < 0 ? "below" : "above"} the reference price`;
};

/** One price as a bar, so the gaps between the three can be seen. */
const Price = ({ label, price, largest, muted, children }: { label: string; price: number; largest: number; muted?: boolean; children?: ReactNode }) => (
  <div>
    <div className="flex flex-wrap items-baseline justify-between gap-x-4"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-semibold tabular-nums">{formatEstimate(price)}</dd></div>
    <span aria-hidden className="mt-2 block h-2 overflow-hidden rounded-full bg-secondary"><span className={`block h-full rounded-full ${muted ? "bg-input" : "bg-primary"}`} style={{ width: `${(price / largest) * 100}%` }} /></span>
    {children && <dd className="mt-1.5 text-xs text-muted-foreground">{children}</dd>}
  </div>
);

type Result = NonNullable<ReturnType<typeof dealEstimate>>["planned"];
const Estimate = ({ title, result }: { title: string; result: Result }) => (
  <div className="rounded-xl bg-muted p-4 @xl:p-5">
    <h3 className="text-sm text-muted-foreground">{title}</h3>
    <p className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums ${result.profit < 0 ? "text-destructive" : ""}`}>
      {formatEstimate(Math.abs(result.profit))} <span className="text-sm font-medium tracking-normal">{result.profit < 0 ? "loss" : "profit"}</span>
    </p>
    <dl className="mt-4 grid gap-1.5 text-sm">
      {[["Sales", formatEstimate(result.sales)], ["Goods and other costs", formatEstimate(result.costs)], ["Margin on sales", result.marginPct === null ? "None" : formatPercent(Math.round(result.marginPct * 10) / 10)]].map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4"><dt className="text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{value}</dd></div>
      ))}
    </dl>
  </div>
);

const NO_COMPARISON = {
  "no-benchmark": (commodity: string) => `No published price is comparable with this ${commodity.toLowerCase()}, so there is nothing to compare these prices with, and no price alert.`,
  "no-weight": () => "Reference prices are per tonne, and these goods are counted in a unit with no fixed weight, so they can't be compared.",
  unavailable: () => "No reference price is available in naira just now, so there is nothing to compare these prices with.",
} as const;

/** What the outstanding principal rests on if the market is right, and how the market has moved since the deal was priced. */
function Exposure({ transaction, market }: { transaction: Transaction; market: Extract<DealMarket, { status: "ok" }> }) {
  const { verifiedVolume, outstanding, unit, commodity, prices, priceAlertPct } = transaction;
  const goods = verifiedVolume === null ? null : priceExposure({ volume: verifiedVolume, price: market.latest.price, outstanding });
  return (
    <div className="mt-6 border-t pt-5">
      <h3 className="text-sm font-semibold">Price exposure</h3>
      <ul className="mt-2 grid max-w-[72ch] gap-2 text-sm">
        {goods && goods.cover !== null && goods.fallPct !== null && (
          <li>
            At the reference price, the verified {formatVolume(verifiedVolume ?? 0, unit)} would be worth {formatEstimate(goods.value)}, or {formatPercent(Math.round(goods.cover * 100))} of
            the {formatNaira(outstanding)} outstanding.{" "}
            {goods.fallPct >= 0 ? `The price could fall ${rounded(goods.fallPct)} before those goods were worth less than the principal.` : "Those goods are worth less than the principal."}
          </li>
        )}
        <li>
          {market.movePct === null || !market.base
            ? `The reference price for ${prices ? formatMonth(prices.pricedOn.slice(0, 7)) : "that month"}, when this was priced, isn't available yet, so its movement since can't be measured.`
            : market.base.month === market.latest.month
              ? `This was priced in ${formatMonth(market.base.month)}, the latest month published. An alert is raised if the reference price of ${commodity.toLowerCase()} falls more than ${formatPercent(priceAlertPct)} from there.`
              : `In naira, the reference price is ${formatChange(market.movePct)} since ${formatMonth(market.base.month)}, when this was priced. An alert is raised if it falls more than ${formatPercent(priceAlertPct)}.`}
        </li>
      </ul>
    </div>
  );
}

/** What a deal was priced at, set against the market, and what it should earn. Estimates, so kept apart from the money that is recorded. */
export function DealPrices({ transaction, market, action }: { transaction: Transaction; market: Market | undefined; action?: ReactNode }) {
  const { prices, commodity, unit } = transaction;
  const compared = dealMarket({ commodity, unit, pricedOn: prices?.pricedOn ?? null }, market, new Date());
  const estimate = dealEstimate(transaction, compared);
  if (!prices || !estimate) {
    return <Panel title="Prices and profit" action={action}><Quiet>No agreed prices are recorded for this transaction, so its profit can&apos;t be estimated.</Quiet></Panel>;
  }
  const latest = compared.status === "ok" ? compared.latest : null;
  const largest = Math.max(prices.purchase, prices.selling, latest?.price ?? 0);
  const goods = estimate.volume === null ? `one ${unit}` : `the ${estimate.verified ? "verified" : "expected"} ${formatVolume(estimate.volume, unit)}`;
  return (
    <Panel title="Prices and profit" action={action} note={`Agreed on ${formatDate(prices.pricedOn)}. Prices are in naira per ${unit}.`} className="@container">
      <dl className="grid gap-5">
        <Price label="Agreed purchase price" price={prices.purchase} largest={largest}>{latest && against(prices.purchase, latest.price)}</Price>
        <Price label="Projected selling price" price={prices.selling} largest={largest}>{latest && against(prices.selling, latest.price)}</Price>
        {latest && compared.status === "ok" && <Price label={`Reference price, ${formatMonth(latest.month)}`} price={latest.price} largest={largest} muted>{compared.reference.limitation}</Price>}
      </dl>
      {compared.status !== "ok" && <Quiet className="mt-5">{NO_COMPARISON[compared.status](commodity)}</Quiet>}

      <h3 className="mt-6 border-t pt-5 text-sm font-semibold">Estimated result on {goods}</h3>
      <div className="mt-3 grid gap-4 @xl:grid-cols-2">
        <Estimate title="At the projected selling price" result={estimate.planned} />
        {estimate.market && <Estimate title="At the reference price" result={estimate.market} />}
      </div>
      {compared.status === "ok" && <Exposure transaction={transaction} market={compared} />}
      <p className="mt-5 border-t pt-4 text-xs text-muted-foreground">
        Estimates, before tax and the cost of finance. They assume all of those goods are sold at one price, and take {formatNaira(prices.otherCosts)} per {unit} for other costs such as
        transport and storage. They never change exposure or repayments.
      </p>
    </Panel>
  );
}
