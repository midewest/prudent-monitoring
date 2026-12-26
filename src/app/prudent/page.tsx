import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Figures } from "@/components/figures";
import { PageLoading } from "@/components/page-loading";
import { OpenAlerts, TransactionTable } from "@/components/portfolio-tables";
import { Table, Td, Th } from "@/components/table";
import { Button } from "@/components/ui/button";
import { listAlerts } from "@/lib/alerts/data";
import { requireRole } from "@/lib/auth/access";
import { portfolioTotals } from "@/lib/calculations";
import { formatNaira } from "@/lib/format";
import { listTransactions, type Transaction } from "@/lib/transactions/data";

export const metadata: Metadata = { title: "Portfolio overview" };

export default function OverviewPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  await requireRole("prudent");
  const [transactions, alerts] = await Promise.all([listTransactions(), listAlerts("open")]);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Portfolio overview</h1>
        <Button asChild><Link href="/prudent/transactions/new">New transaction</Link></Button>
      </div>
      <div className="mt-6"><Figures {...portfolioTotals(transactions)} /></div>
      {transactions.length === 0
        ? <p className="mt-8 text-sm text-muted-foreground">There are no transactions yet. Create the first one to start monitoring it.</p>
        : (
          <>
            <OpenAlerts alerts={alerts} transactions={transactions} area="/prudent" />
            <ByInvestor transactions={transactions} />
            <TransactionTable transactions={transactions} viewer="prudent" />
          </>
        )}
    </>
  );
}

function ByInvestor({ transactions }: { transactions: Transaction[] }) {
  const investors = [...Map.groupBy(transactions, (t) => t.investor.id).values()]
    .map((theirs) => ({ ...theirs[0].investor, count: theirs.length, ...portfolioTotals(theirs) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold">Exposure by investor</h2>
      <Table label="Exposure by investor">
        <thead>
          <tr><Th>Investor</Th><Th amount>Transactions</Th><Th amount>Deployed</Th><Th amount>Repaid</Th><Th amount>Outstanding</Th></tr>
        </thead>
        <tbody>
          {investors.map((investor) => (
            <tr key={investor.id}>
              <Td>{investor.name}</Td>
              <Td amount>{investor.count}</Td>
              <Td amount>{formatNaira(investor.deployed)}</Td>
              <Td amount>{formatNaira(investor.repaid)}</Td>
              <Td amount><strong className="font-semibold">{formatNaira(investor.outstanding)}</strong></Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}
