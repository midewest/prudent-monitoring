import type { ReactNode } from "react";
import { AlertIcon } from "@/components/icons";
import { Panel, Quiet } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import type { Alert } from "@/lib/alerts/data";
import { formatDate, formatPercent, formatVolume } from "@/lib/format";

const Item = ({ label, children }: { label: string; children: ReactNode }) => (
  <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-sm font-medium">{children}</dd></div>
);

/** A transaction's procurement alerts. They measure goods, so they never show an amount of money. */
export function RiskAlerts({ alerts, none, source }: { alerts: Alert[]; none: string; source: (alert: Alert) => ReactNode }) {
  const open = alerts.filter((alert) => alert.open), closed = alerts.filter((alert) => !alert.open);
  return (
    <Panel title="Risk alerts" action={open.length > 0 && <Badge variant="bad">{open.length} open</Badge>}>
      {open.length === 0 && <Quiet>{none}</Quiet>}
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
            <Item label="Shortfall"><strong className="text-xl font-semibold tracking-tight text-destructive">{formatPercent(alert.shortfallPct)}</strong></Item>
            <Item label="Verified volume">{formatVolume(alert.verifiedVolume, alert.unit)}<span className="block font-normal">{source(alert)}</span></Item>
            <Item label="Expected volume">{formatVolume(alert.expectedVolume, alert.unit)}</Item>
            <Item label="Alert threshold">{formatPercent(alert.thresholdPct)}</Item>
            <Item label="Raised">{formatDate(alert.raisedAt)}{alert.updatedAt && <span className="block font-normal text-muted-foreground">Last updated {formatDate(alert.updatedAt)}</span>}</Item>
          </dl>
          <Quiet className="mt-4">
            This is a shortfall in goods, not a financial loss. Outstanding exposure is measured separately and changes only when a repayment is recorded or reversed.
          </Quiet>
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
