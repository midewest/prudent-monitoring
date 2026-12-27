import { AlertIcon, CheckIcon } from "@/components/icons";
import { Panel } from "@/components/panel";
import { nameFor, type Area } from "@/components/position";
import { ProcurementGauge, ProcurementScale } from "@/components/procurement-gauge";
import { ProcurementStatus } from "@/components/procurement-status";
import { measure, Scale } from "@/components/scale";
import { Table, Td, Th, Tr } from "@/components/table";
import { TextLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import type { Alert } from "@/lib/alerts/data";
import type { Role } from "@/lib/auth/roles";
import { formatDate, formatEstimate, formatMonth, formatNaira, formatPercent } from "@/lib/format";
import type { Transaction } from "@/lib/transactions/data";

/** What needs attention across a portfolio, each with the scale that shows why. */
export function OpenAlerts({ alerts, transactions, area }: { alerts: Alert[]; transactions: Transaction[]; area: Area }) {
  return (
    <Panel title="Open risk alerts" flush action={alerts.length > 0 && <Badge variant="bad">{alerts.length} open</Badge>}>
      {alerts.length === 0
        ? (
          <p className="flex items-center gap-3 px-5 py-6 text-sm text-muted-foreground sm:px-6">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-good-soft text-good"><CheckIcon /></span>
            Verified procurement and reference prices are within their thresholds wherever they can be measured.
          </p>
        )
        : (
          <ul>
            {alerts.map((alert) => {
              const transaction = transactions.find((t) => t.id === alert.transactionId);
              return (
                <li key={alert.id} className="grid gap-x-10 gap-y-5 border-b px-5 py-6 last:border-b-0 sm:px-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:items-center">
                  <div className="flex gap-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-destructive-soft text-destructive"><AlertIcon /></span>
                    <div className="min-w-0">
                      <p className="text-2xl font-semibold tracking-tight text-destructive">{formatPercent(alert.kind === "shortfall" ? alert.shortfallPct : alert.fallPct)} <span className="text-sm font-medium tracking-normal">{alert.kind === "shortfall" ? "shortfall" : "price fall"}</span></p>
                      <TextLink href={`${area}/transactions/${alert.transactionId}`} className="mt-0.5 block text-sm font-medium">
                        {transaction ? nameFor(area, transaction) : "Open the transaction"}
                      </TextLink>
                      <p className="mt-0.5 text-xs text-muted-foreground">Raised {formatDate(alert.raisedAt)}, threshold {formatPercent(alert.thresholdPct)}</p>
                    </div>
                  </div>
                  {alert.kind === "shortfall"
                    ? <ProcurementScale expected={alert.expectedVolume} verified={alert.verifiedVolume} thresholdPct={alert.thresholdPct} unit={alert.unit} />
                    : (
                      <Scale
                        {...measure(alert.latest.price, alert.base.price, alert.thresholdPct)} alertBelow={formatEstimate(alert.base.price * (1 - alert.thresholdPct / 100))}
                        now={`${formatEstimate(alert.latest.price)} in ${formatMonth(alert.latest.month)}`} full={`${formatEstimate(alert.base.price)} in ${formatMonth(alert.base.month)}`}
                      />
                    )}
                  <p className="max-w-[72ch] text-sm md:col-span-2">{alert.explanation}</p>
                </li>
              );
            })}
          </ul>
        )}
    </Panel>
  );
}

/** Each viewer sees the parties other than themselves. An investee sees which investor has access to each one. */
export function TransactionTable({ transactions, viewer }: { transactions: Transaction[]; viewer: Role }) {
  const investee = viewer === "investee";
  const showInvestor = viewer !== "investor";
  const received = investee ? "Received" : "Deployed";
  return (
    <Panel title="Transactions" flush className="mt-6">
      <Table label="Transactions">
        <thead>
          <Tr>
            <Th>{investee ? "Commodity" : "Investee"}</Th>{showInvestor && <Th>Investor</Th>}
            <Th amount>{received}</Th><Th amount>Repaid</Th><Th amount>Outstanding</Th><Th>Verified procurement</Th>
          </Tr>
        </thead>
        <tbody>
          {transactions.map((t) => (
            <Tr key={t.id}>
              <Td>
                <TextLink href={`/${viewer}/transactions/${t.id}`} className="font-medium">{investee ? t.commodity : t.investee.name}</TextLink>
                {!investee && <span className="block text-muted-foreground">{t.commodity}</span>}
              </Td>
              {showInvestor && <Td label="Investor">{t.investor.name}</Td>}
              <Td amount label={received}>{formatNaira(t.capitalDeployed)}</Td>
              <Td amount label="Repaid">{formatNaira(t.repaid)}</Td>
              <Td amount label="Outstanding"><strong className="font-semibold">{formatNaira(t.outstanding)}</strong></Td>
              <Td label="Procurement">
                <div>
                  <ProcurementStatus procurement={t.procurement} />
                  <ProcurementGauge expected={t.expectedVolume} verified={t.verifiedVolume} thresholdPct={t.thresholdPct} className="mt-2.5 w-44" />
                </div>
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </Panel>
  );
}
