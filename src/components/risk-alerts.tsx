import type { ReactNode } from "react";
import { AlertIcon } from "@/components/icons";
import { Panel, Quiet } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import type { Alert, PriceAlert, ShortfallAlert } from "@/lib/alerts/data";
import { formatDate, formatEstimate, formatMonth, formatPercent, formatVolume } from "@/lib/format";
import { benchmarkFor } from "@/lib/prices/references";
import type { Transaction } from "@/lib/transactions/data";

const Item = ({ label, children }: { label: string; children: ReactNode }) => (
  <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-sm font-medium">{children}</dd></div>
);

const Headline = ({ children }: { children: ReactNode }) => <strong className="text-xl font-semibold tracking-tight text-destructive">{children}</strong>;

const ShortfallFigures = ({ alert, source }: { alert: ShortfallAlert; source: (alert: ShortfallAlert) => ReactNode }) => (
  <>
    <Item label="Shortfall"><Headline>{formatPercent(alert.shortfallPct)}</Headline></Item>
    <Item label="Verified volume">{formatVolume(alert.verifiedVolume, alert.unit)}<span className="block font-normal">{source(alert)}</span></Item>
    <Item label="Expected volume">{formatVolume(alert.expectedVolume, alert.unit)}</Item>
  </>
);
const PriceFigures = ({ alert: { fallPct, latest, base } }: { alert: PriceAlert }) => (
  <>
    <Item label="Price fall"><Headline>{formatPercent(fallPct)}</Headline></Item>
    <Item label={formatMonth(latest.month)}>{formatEstimate(latest.price)}<span className="block font-normal text-muted-foreground">per tonne</span></Item>
    <Item label={`${formatMonth(base.month)}, when priced`}>{formatEstimate(base.price)}<span className="block font-normal text-muted-foreground">per tonne</span></Item>
  </>
);
const NOTE = {
  shortfall: "This is a shortfall in goods, not a financial loss. Outstanding exposure is measured separately and changes only when a repayment is recorded or reversed.",
  price_fall: "This compares a published reference price in two months, in naira. It doesn't mean any goods were sold for less, and it doesn't change outstanding exposure.",
} as const;

/** What would raise an alert on a transaction that has none. */
function watched({ commodity, expectedVolume, thresholdPct, prices, priceAlertPct }: Transaction) {
  const goods = expectedVolume !== null && `verified procurement falls more than ${formatPercent(thresholdPct)} short of the expected volume`;
  const market = prices !== null && benchmarkFor(commodity) !== undefined
    && `the reference price of ${commodity.toLowerCase()} falls more than ${formatPercent(priceAlertPct)} below its level when this was priced`;
  const raised = [goods, market].filter(Boolean).join(", or ");
  return `No alert is open. ${raised && `One is raised when ${raised}.`} ${goods ? "" : "No expected volume is set, so shortfalls aren't monitored."}`.trim();
}

/** A transaction's risk alerts. They measure goods and market prices, so they never show an amount owed. */
export function RiskAlerts({ alerts, transaction, source }: { alerts: Alert[]; transaction: Transaction; source: (alert: ShortfallAlert) => ReactNode }) {
  const open = alerts.filter((alert) => alert.open), closed = alerts.filter((alert) => !alert.open);
  return (
    <Panel title="Risk alerts" action={open.length > 0 && <Badge variant="bad">{open.length} open</Badge>}>
      {open.length === 0 && <Quiet>{watched(transaction)}</Quiet>}
      {open.map((alert) => (
        <article key={alert.id} className="@container border-b pb-6 last:border-b-0 last:pb-0 not-first:pt-6">
          <div className="flex gap-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-destructive-soft text-destructive"><AlertIcon /></span>
            <div className="min-w-0">
              <h3 className="text-base font-semibold">{alert.title}</h3>
              <p className="mt-0.5 max-w-[68ch] text-sm">{alert.explanation}</p>
            </div>
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 rounded-xl bg-muted p-4 @lg:grid-cols-3 @2xl:grid-cols-5 @2xl:p-5">
            {alert.kind === "shortfall" ? <ShortfallFigures alert={alert} source={source} /> : <PriceFigures alert={alert} />}
            <Item label="Alert threshold">{formatPercent(alert.thresholdPct)}</Item>
            <Item label="Raised">{formatDate(alert.raisedAt)}{alert.updatedAt && <span className="block font-normal text-muted-foreground">Last updated {formatDate(alert.updatedAt)}</span>}</Item>
          </dl>
          <Quiet className="mt-4">{NOTE[alert.kind]}</Quiet>
        </article>
      ))}
      {closed.length > 0 && (
        <div className="mt-6 border-t pt-5">
          <h3 className="text-sm font-semibold">Closed alerts</h3>
          <ul className="mt-2 text-sm">
            {closed.map((alert) => (
              <li key={alert.id} className="border-b py-3 last:border-b-0 last:pb-0">
                <p className="text-muted-foreground">
                  {alert.title}, raised {formatDate(alert.raisedAt)}{alert.closed && `, closed ${formatDate(alert.closed.at)}`}
                </p>
                <p className="mt-1 max-w-[68ch]">{alert.closed && alert.closed.why}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Panel>
  );
}
