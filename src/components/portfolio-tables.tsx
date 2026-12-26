import { ProcurementGauge } from "@/components/procurement-gauge";
import { ProcurementStatus } from "@/components/procurement-status";
import { Table, Td, Th } from "@/components/table";
import { TextLink } from "@/components/text-link";
import type { Alert } from "@/lib/alerts/data";
import type { HOME_PATH, Role } from "@/lib/auth/roles";
import { formatDate, formatNaira, formatPercent, formatVolume } from "@/lib/format";
import type { Transaction } from "@/lib/transactions/data";

type Area = (typeof HOME_PATH)[Role];

/** What the signed-in user's organisation calls a transaction: its counterparty, or for an investee its goods. */
const nameFor = (area: Area, { investee, commodity }: Transaction) => (area === "/investee" ? commodity : `${investee.name}, ${commodity}`);

export function OpenAlerts({ alerts, transactions, area }: { alerts: Alert[]; transactions: Transaction[]; area: Area }) {
  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold">Open risk alerts</h2>
      {alerts.length === 0
        ? <p className="mt-3 text-sm text-muted-foreground">Verified procurement is within its threshold wherever it has been measured.</p>
        : (
          <Table label="Open risk alerts">
            <thead><tr><Th>Transaction</Th><Th amount>Expected</Th><Th amount>Verified</Th><Th amount>Shortfall</Th><Th amount>Threshold</Th><Th>Raised</Th></tr></thead>
            <tbody>
              {alerts.map((alert) => {
                const transaction = transactions.find((t) => t.id === alert.transactionId);
                return (
                  <tr key={alert.id}>
                    <Td>
                      <TextLink href={`${area}/transactions/${alert.transactionId}`} className="font-medium">
                        {transaction ? nameFor(area, transaction) : "Open the transaction"}
                      </TextLink>
                    </Td>
                    <Td amount>{formatVolume(alert.expectedVolume, alert.unit)}</Td>
                    <Td amount>{formatVolume(alert.verifiedVolume, alert.unit)}</Td>
                    <Td amount><strong className="font-semibold">{formatPercent(alert.shortfallPct)}</strong></Td>
                    <Td amount>{formatPercent(alert.thresholdPct)}</Td>
                    <Td>{formatDate(alert.raisedAt)}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
    </section>
  );
}

/** Each viewer sees the parties other than themselves. An investee isn't told who their investor is. */
export function TransactionTable({ transactions, viewer }: { transactions: Transaction[]; viewer: Role }) {
  const investee = viewer === "investee";
  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold">Transactions</h2>
      <Table label="Transactions">
        <thead>
          <tr>
            {!investee && <Th>Investee</Th>}<Th>Commodity</Th>{viewer === "prudent" && <Th>Investor</Th>}
            <Th amount>{investee ? "Received" : "Deployed"}</Th><Th amount>Repaid</Th><Th amount>Outstanding</Th><Th>Verified procurement</Th>
          </tr>
        </thead>
        <tbody>
          {transactions.map((t) => {
            const link = (name: string) => <TextLink href={`/${viewer}/transactions/${t.id}`} className="font-medium">{name}</TextLink>;
            return (
              <tr key={t.id}>
                {!investee && <Td>{link(t.investee.name)}</Td>}
                <Td>{investee ? link(t.commodity) : t.commodity}</Td>
                {viewer === "prudent" && <Td>{t.investor.name}</Td>}
                <Td amount>{formatNaira(t.capitalDeployed)}</Td>
                <Td amount>{formatNaira(t.repaid)}</Td>
                <Td amount><strong className="font-semibold">{formatNaira(t.outstanding)}</strong></Td>
                <Td>
                  <ProcurementStatus procurement={t.procurement} />
                  <ProcurementGauge expected={t.expectedVolume} verified={t.verifiedVolume} thresholdPct={t.thresholdPct} className="mt-2.5 w-40" />
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
    </section>
  );
}
