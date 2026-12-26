import type { ReactNode } from "react";
import { Fact } from "@/components/facts";
import { Badge } from "@/components/ui/badge";
import type { Alert } from "@/lib/alerts/data";
import { formatDate, formatPercent, formatVolume } from "@/lib/format";

/** A transaction's procurement alerts. They measure goods, so they never show an amount of money. */
export function RiskAlerts({ alerts, none, source }: { alerts: Alert[]; none: string; source: (alert: Alert) => ReactNode }) {
  const closed = alerts.filter((alert) => !alert.open);
  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold">Risk alerts</h2>
      {closed.length === alerts.length && <p className="mt-3 text-sm text-muted-foreground">{none}</p>}
      {alerts.filter((alert) => alert.open).map((alert) => (
        <article key={alert.id} className="mt-3 rounded-md border border-destructive/50 p-5 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-base font-semibold">{alert.title}</h3>
            <Badge variant="destructive">Open</Badge>
          </div>
          <p className="mt-2 max-w-2xl">{alert.explanation}</p>
          <dl className="mt-3 max-w-2xl border-t">
            <Fact label="Expected volume">{formatVolume(alert.expectedVolume, alert.unit)}</Fact>
            <Fact label="Verified volume">
              {formatVolume(alert.verifiedVolume, alert.unit)}
              <span className="block">{source(alert)}</span>
            </Fact>
            <Fact label="Shortfall"><strong className="font-semibold">{formatPercent(alert.shortfallPct)}</strong></Fact>
            <Fact label="Alert threshold">{formatPercent(alert.thresholdPct)}</Fact>
            <Fact label="Raised">{formatDate(alert.raisedAt)}</Fact>
            {alert.updatedAt && <Fact label="Last updated">{formatDate(alert.updatedAt)}</Fact>}
          </dl>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            This is a shortfall in goods, not a financial loss. Outstanding exposure is measured separately and changes only when a repayment is recorded or reversed.
          </p>
        </article>
      ))}
      {closed.length > 0 && (
        <>
          <h3 className="mt-6 text-sm font-semibold">Closed alerts</h3>
          <ul className="mt-2 border-t text-sm">
            {closed.map((alert) => (
              <li key={alert.id} className="border-b py-3">
                <p className="text-muted-foreground">
                  {alert.title}, raised {formatDate(alert.raisedAt)}{alert.closed && `, closed ${formatDate(alert.closed.at)}`}
                </p>
                <p className="mt-1 max-w-2xl">{alert.closed && alert.closed.why}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
