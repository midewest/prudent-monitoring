import type { ReactNode } from "react";
import { Fact } from "@/components/facts";
import { TextLink } from "@/components/text-link";
import { formatChange, formatDate, formatMoney, formatMonth } from "@/lib/format";
import { getMarketReference, type Figure, type MarketReference } from "@/lib/prices/data";
import { SOURCE } from "@/lib/prices/references";

const AGE = {
  current: "Current. This is a monthly figure, not a live price.",
  older: "Older. A newer month may be available.",
  stale: "Out of date, by two months or more.",
} as const;

const Quiet = ({ children }: { children: ReactNode }) => <p className="mt-3 text-sm text-muted-foreground">{children}</p>;

/** What a flag on a figure means for whoever is reading it. */
const review = ({ change, unusual, implausible, decision }: Figure) => {
  if (!unusual && !implausible) return null;
  const what = unusual && change !== null ? `Unusual change: ${formatChange(change)} on the previous figure.` : "Outside the range we expect.";
  return `${what} ${decision === "accepted" ? "Prudent has reviewed this figure." : "Prudent hasn't reviewed this figure yet."}`;
};

/** One reference in full. It says what the figure is and isn't before anyone can mistake it for a valuation. */
export function MarketReferenceDetails({ market }: { market: MarketReference }) {
  if (market.status === "none") return <Quiet>There is no market reference for {market.commodity}.</Quiet>;
  const { reference } = market;
  if (market.status === "unavailable") return <Quiet>The market reference couldn&apos;t be loaded just now. Nothing else on this page is affected.</Quiet>;
  if (market.status === "empty") return <><p className="mt-3 text-sm">{reference.description}</p><Quiet>No figure is available yet.</Quiet></>;

  const { figure } = market, flag = review(figure);
  return (
    <>
      <p className="mt-3 font-display text-4xl font-bold tracking-tight text-link">
        {formatMoney(figure.price, figure.currency)} <span className="font-sans text-base font-normal text-muted-foreground">per tonne</span>
      </p>
      <p className="mt-1 text-sm">{figure.description}</p>
      {reference.notComparable && (
        <p className="mt-3 rounded-md border border-destructive/50 p-4 text-sm font-medium">
          <span className="text-destructive">Warning.</span> {reference.notComparable}
        </p>
      )}
      <dl className="mt-3 border-t text-sm">
        <Fact label="Month covered">
          {formatMonth(figure.month)}
          <span className={`block ${market.freshness === "stale" ? "font-medium text-destructive" : "text-muted-foreground"}`}>{AGE[market.freshness]}</span>
        </Fact>
        {flag && <Fact label="Check"><span className="block max-w-sm">{flag}</span></Fact>}
        <Fact label="Published">{formatDate(figure.publishedAt)}</Fact>
        <Fact label="Limits"><span className="block max-w-sm">{reference.limitation}</span></Fact>
        <Fact label="Source">
          <TextLink href={figure.sourceUrl} target="_blank" rel="noreferrer">{figure.source}</TextLink>
          <span className="block break-all text-muted-foreground">Series {figure.series}</span>
          <span className="block text-muted-foreground">Price per tonne worked out by Prudent from the published value and weight.</span>
        </Fact>
      </dl>
    </>
  );
}

/** The reference for one transaction's commodity. Nothing here is used in any calculation. */
export async function MarketReferencePanel({ commodity, children }: { commodity: string; children?: ReactNode }) {
  return (
    <section className="mt-10 max-w-2xl">
      <h2 className="text-lg font-semibold">Market reference</h2>
      <MarketReferenceDetails market={await getMarketReference(commodity)} />
      <Quiet>For information only. It isn&apos;t a valuation, and isn&apos;t used in exposure, repayments or risk alerts.</Quiet>
      {children}
    </section>
  );
}

export const CREDIT = `Source: ${SOURCE}. Prices per tonne worked out by Prudent from the published value and weight.`;
