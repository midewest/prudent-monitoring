import type { ReactNode } from "react";
import { AlertIcon } from "@/components/icons";
import { Panel, Quiet } from "@/components/panel";
import { TextLink } from "@/components/text-link";
import { formatChange, formatDate, formatEstimate, formatMoney, formatMonth } from "@/lib/format";
import { getMarketReferences, type Figure, type MarketReference } from "@/lib/prices/data";
import type { Market } from "@/lib/prices/deal";
import { SOURCES } from "@/lib/prices/references";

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

/**
 * One reference in full. It says what the figure is and isn't before anyone can mistake it for a valuation. `market` is
 * the same reference in naira, where it is used for comparison.
 */
export function MarketReferenceDetails({ reference: found, market, chart }: { reference: MarketReference; market?: Market; chart?: ReactNode }) {
  const { reference } = found;
  if (found.status === "unavailable") return <Quiet>The market reference couldn&apos;t be loaded just now. Nothing else on this page is affected.</Quiet>;
  if (found.status === "empty") return <><p className="text-sm">{reference.description}</p><Quiet className="mt-3">No figure is available yet.</Quiet></>;

  const { figure } = found, flag = review(figure);
  const naira = market?.find(({ month }) => month === figure.month);
  return (
    <>
      <p className="text-2xl font-semibold tracking-tight">
        {formatMoney(figure.price, figure.currency)} <span className="text-sm font-normal tracking-normal text-muted-foreground">per tonne</span>
      </p>
      {naira && <p className="mt-0.5 text-sm text-muted-foreground">About {formatEstimate(naira.price)} at that month&apos;s official rate</p>}
      {chart}
      <p className={`text-sm ${chart ? "mt-5" : "mt-2"}`}>{figure.description}</p>
      {reference.notComparable && (
        <p className="mt-4 flex gap-3 rounded-xl bg-warn-soft p-4 text-sm">
          <AlertIcon className="text-warn" /><span><strong className="font-semibold text-warn">Warning.</strong> {reference.notComparable}</span>
        </p>
      )}
      <dl className="mt-5 grid gap-3.5 border-t pt-4 text-sm">
        <Item label="Month covered">
          {formatMonth(figure.month)}{figure.change !== null && !flag && `, ${formatChange(figure.change)} on the previous figure`}
          <span className={`block text-xs ${found.freshness === "stale" ? "font-medium text-warn" : "text-muted-foreground"}`}>{AGE[found.freshness]}</span>
        </Item>
        {flag && <Item label="Check">{flag}</Item>}
        <Item label="Published">{formatDate(figure.publishedAt)}</Item>
        <Item label="Limits">{reference.limitation}</Item>
        <Item label="Source">
          <TextLink href={figure.sourceUrl} target="_blank" rel="noreferrer">{figure.source}</TextLink>
          <span className="mt-1 block text-xs break-all text-muted-foreground">Series {figure.series}</span>
          <span className="block text-xs text-muted-foreground">{SOURCES[reference.source].how}</span>
        </Item>
      </dl>
    </>
  );
}

/** A second source for the same commodity, folded away under its figure. */
const Second = ({ reference }: { reference: MarketReference }) => (
  <details className="mt-5 border-t pt-4 text-sm">
    <summary className="cursor-pointer font-medium text-link outline-offset-2 focus-visible:outline-2">
      Also from {SOURCES[reference.reference.source].name}{reference.status === "ok" && `: ${formatMoney(reference.figure.price, reference.figure.currency)} per tonne, ${formatMonth(reference.figure.month)}`}
    </summary>
    <div className="mt-4"><MarketReferenceDetails reference={reference} /></div>
  </details>
);

/** What is published for one transaction's commodity, the reference its prices are compared with first. */
export async function MarketReferencePanel({ commodity, market, children }: { commodity: string; market: Market | undefined; children?: ReactNode }) {
  const [main, ...others] = await getMarketReferences(commodity);
  return (
    <Panel title="Market reference">
      {main ? <MarketReferenceDetails reference={main} market={market} /> : <Quiet>There is no market reference for {commodity}.</Quiet>}
      {others.map((reference) => <Second key={reference.reference.source} reference={reference} />)}
      <p className="mt-4 border-t pt-4 text-xs text-muted-foreground">
        {main?.reference.benchmark
          ? "A published reference, not a quote for these goods or a valuation. It's used to estimate profit and to raise price alerts, and never changes exposure or repayments."
          : "For information only. It isn't a valuation, and isn't used in exposure, repayments or risk alerts."}
      </p>
      {children}
    </Panel>
  );
}
