import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CommodityExposure } from "@/components/commodity-exposure";
import { PlusIcon } from "@/components/icons";
import { MilestonesToWatch } from "@/components/milestones";
import { PageHeader } from "@/components/page-header";
import { PageLoading } from "@/components/page-loading";
import { Panel, Quiet } from "@/components/panel";
import { OpenAlerts, TransactionTable } from "@/components/portfolio-tables";
import { OutstandingByTransaction, Position } from "@/components/position";
import { Button } from "@/components/ui/button";
import { listAlerts } from "@/lib/alerts/data";
import { requireRole } from "@/lib/auth/access";
import { portfolioTotals } from "@/lib/calculations";
import { formatNaira } from "@/lib/format";
import { listMilestones } from "@/lib/milestones/data";
import { getMarkets } from "@/lib/prices/data";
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
  const [milestones, markets] = await Promise.all([listMilestones(transactions), getMarkets(transactions.map((t) => t.commodity))]);
  const empty = transactions.length === 0;
  return (
    <>
      <PageHeader title="Portfolio overview" actions={<Button asChild><Link href="/prudent/transactions/new"><PlusIcon />New transaction</Link></Button>} />
      <div className="mt-7">
        <Position {...portfolioTotals(transactions)}>{!empty && <OutstandingByTransaction transactions={transactions} area="/prudent" />}</Position>
      </div>
      {empty
        ? <Quiet className="mt-8">There are no transactions yet. Create the first one to start monitoring it.</Quiet>
        : (
          <>
            <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
              <OpenAlerts alerts={alerts} transactions={transactions} area="/prudent" />
              <ByInvestor transactions={transactions} />
            </div>
            <CommodityExposure transactions={transactions} markets={markets} />
            <MilestonesToWatch milestones={milestones} transactions={transactions} area="/prudent" />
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
  const largest = Math.max(...investors.map((investor) => investor.outstanding), 1);
  return (
    <Panel title="Exposure by investor">
      <ul className="grid gap-6">
        {investors.map((investor) => (
          <li key={investor.id}>
            <div className="flex items-baseline justify-between gap-4">
              <span className="min-w-0 truncate text-sm font-medium">{investor.name}</span>
              <strong className="text-base font-semibold tabular-nums">{formatNaira(investor.outstanding)}</strong>
            </div>
            {/* How this investor's exposure compares with the largest. The amounts say the same. */}
            <span aria-hidden className="mt-2 block h-1.5 overflow-hidden rounded-full bg-track">
              <span className="block h-full rounded-full bg-primary" style={{ width: `${(investor.outstanding / largest) * 100}%` }} />
            </span>
            <p className="mt-2 text-xs text-muted-foreground">
              {investor.count === 1 ? "1 transaction" : `${investor.count} transactions`}. {formatNaira(investor.deployed)} deployed, {formatNaira(investor.repaid)} repaid.
            </p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
