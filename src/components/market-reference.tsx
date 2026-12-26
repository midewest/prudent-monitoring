import type { ReactNode } from "react";
import { AlertIcon } from "@/components/icons";
import { Panel, Quiet } from "@/components/panel";
import { TextLink } from "@/components/text-link";
import { formatChange, formatDate, formatMoney, formatMonth } from "@/lib/format";
import { getMarketReference, type Figure, type MarketReference } from "@/lib/prices/data";
import { SOURCE } from "@/lib/prices/references";

const AGE = {
  current: "Current. This is a monthly figure, not a live price.",
  older: "Older. A newer month may be available.",
  stale: "Out of date, by two months or more.",
} as const;

const Item = ({ label, children }: { label: string; children: ReactNode }) => (
  <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5">{children}</dd></div>
);

/** What a flag on a figure means for whoever is reading it. */
const review = ({ change, unusual, implausible, decision }: Figure) => {
  if (!unusual && !implausible) return null;
  const what = unusual && change !== null ? `Unusual change: ${formatChange(change)} on the previous figure.` : "Outside the range we expect.";
  return `${what} ${decision === "accepted" ? "Prudent has reviewed this figure." : "Prudent hasn't reviewed this figure yet."}`;
};

/** One reference in full. It says what the figure is and isn't before anyone can mistake it for a valuation. */
export function MarketReferenceDetails({ market, chart }: { market: MarketReference; chart?: ReactNode }) {
  if (market.status === "none") return <Quiet>There is no market reference for {market.commodity}.</Quiet>;
  const { reference } = market;
  if (market.status === "unavailable") return <Quiet>The market reference couldn&apos;t be loaded just now. Nothing else on this page is affected.</Quiet>;
  if (market.status === "empty") return <><p className="text-sm">{reference.description}</p><Quiet className="mt-3">No figure is available yet.</Quiet></>;

  const { figure } = market, flag = review(figure);
  return (
    <>
      <p className="text-2xl font-semibold tracking-tight">
        {formatMoney(figure.price, figure.currency)} <span className="text-sm font-normal tracking-normal text-muted-foreground">per tonne</span>
      </p>
      {chart}
      <p className={`text-sm ${chart ? "mt-5" : "mt-1"}`}>{figure.description}</p>
      {reference.notComparable && (
        <p className="mt-4 flex gap-3 rounded-xl bg-warn-soft p-4 text-sm">
          <AlertIcon className="text-warn" /><span><strong className="font-semibold text-warn">Warning.</strong> {reference.notComparable}</span>
        </p>
      )}
      <dl className="mt-5 grid gap-3.5 border-t pt-4 text-sm">
        <Item label="Month covered">
          {formatMonth(figure.month)}{figure.change !== null && !flag && `, ${formatChange(figure.change)} on the previous figure`}
          <span className={`block text-xs ${market.freshness === "stale" ? "font-medium text-warn" : "text-muted-foreground"}`}>{AGE[market.freshness]}</span>
        </Item>
        {flag && <Item label="Check">{flag}</Item>}
        <Item label="Published">{formatDate(figure.publishedAt)}</Item>
        <Item label="Limits">{reference.limitation}</Item>
        <Item label="Source">
          <TextLink href={figure.sourceUrl} target="_blank" rel="noreferrer">{figure.source}</TextLink>
          <span className="mt-1 block text-xs break-all text-muted-foreground">Series {figure.series}</span>
          <span className="block text-xs text-muted-foreground">Price per tonne worked out by Prudent from the published value and weight.</span>
        </Item>
      </dl>
    </>
  );
}

/** The reference for one transaction's commodity. Nothing here is used in any calculation. */
export async function MarketReferencePanel({ commodity, children }: { commodity: string; children?: ReactNode }) {
  return (
    <Panel title="Market reference">
      <MarketReferenceDetails market={await getMarketReference(commodity)} />
      <p className="mt-4 border-t pt-4 text-xs text-muted-foreground">For information only. It isn&apos;t a valuation, and isn&apos;t used in exposure, repayments or risk alerts.</p>
      {children}
    </Panel>
  );
}

export const CREDIT = `Source: ${SOURCE}. Prices per tonne worked out by Prudent from the published value and weight.`;
