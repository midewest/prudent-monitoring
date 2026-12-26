import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AuditTimeline } from "@/app/prudent/audit-timeline";
import { RecommendationSteps } from "@/app/prudent/recommendation-forms";
import { Fact, Facts } from "@/components/facts";
import { Figures } from "@/components/figures";
import { MarketReferencePanel } from "@/components/market-reference";
import { PageLoading } from "@/components/page-loading";
import { ProcurementStatus } from "@/components/procurement-status";
import { RecommendationList } from "@/components/recommendation-list";
import { RepaymentHistory } from "@/components/repayment-history";
import { ReportStatus } from "@/components/report-status";
import { ResetOnHide } from "@/components/reset-on-hide";
import { RiskAlerts } from "@/components/risk-alerts";
import { Table, Td, Th } from "@/components/table";
import { TextLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { listAlerts } from "@/lib/alerts/data";
import { listAudit } from "@/lib/audit/data";
import { requireRole } from "@/lib/auth/access";
import { formatDate, formatPercent, formatVolume } from "@/lib/format";
import { listRecommendations } from "@/lib/recommendations/data";
import { listReports, type ListedReport } from "@/lib/reports/data";
import { getTransaction, type Transaction } from "@/lib/transactions/data";

export const metadata: Metadata = { title: "Transaction" };

export default function TransactionPage({ params }: PageProps<"/prudent/transactions/[id]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Details params={params} />
    </Suspense>
  );
}

async function Details({ params }: Pick<PageProps<"/prudent/transactions/[id]">, "params">) {
  await requireRole("prudent");
  const transaction = await getTransaction((await params).id);
  if (!transaction) notFound();
  const [reports, alerts, recommendations, history] = await Promise.all([
    listReports(transaction.id), listAlerts({ transactionId: transaction.id }), listRecommendations({ transaction_id: transaction.id }),
    listAudit({ transactionId: transaction.id, size: 5 }),
  ]);

  const { investee, investor, commodity, unit, expectedVolume, verifiedVolume } = transaction;
  return (
    <>
      <TextLink href="/prudent" className="text-sm">Portfolio overview</TextLink>
      <h1 className="mt-3 text-2xl font-semibold">{investee.name}</h1>
      <p className="mt-1 text-muted-foreground">{commodity}, financed by {investor.name}</p>
      <div className="mt-6">
        <Figures deployed={transaction.capitalDeployed} repaid={transaction.repaid} outstanding={transaction.outstanding} />
      </div>
      <RiskAlerts
        alerts={alerts}
        none={expectedVolume === null
          ? "No expected volume is set, so shortfalls can't be monitored."
          : `No alert is open. One is raised when verified procurement falls more than ${formatPercent(transaction.thresholdPct)} short of the expected volume.`}
        source={(alert) => <TextLink href={`/prudent/reports/${alert.reportId}`}>See the report</TextLink>}
      />
      <div className="mt-10 grid gap-10 md:grid-cols-2">
        <Facts title="Procurement">
          <Fact label="Expected volume">{expectedVolume === null ? "Not set" : formatVolume(expectedVolume, unit)}</Fact>
          <Fact label="Verified volume">{verifiedVolume === null ? "No published report yet" : formatVolume(verifiedVolume, unit)}</Fact>
          <Fact label="Result"><ProcurementStatus procurement={transaction.procurement} /></Fact>
          <Fact label="Alert threshold">
            Shortfall above {formatPercent(transaction.thresholdPct)}
            <TextLink href={`/prudent/transactions/${transaction.id}/terms`} className="block">Change monitoring terms</TextLink>
          </Fact>
        </Facts>
        <Facts title="Assignment">
          <Fact label="Investee">{investee.name}</Fact>
          <Fact label="Investor">{investor.name}</Fact>
          <Fact label="Commodity">{commodity}</Fact>
          <Fact label="Created">{formatDate(transaction.createdAt)}</Fact>
        </Facts>
      </div>
      <Repayments transaction={transaction} />
      <Reports transaction={transaction} reports={reports} />
      <MarketReferencePanel commodity={commodity}>
        <TextLink href="/prudent/prices" className="mt-3 block text-sm">See all market references</TextLink>
      </MarketReferencePanel>
      <section className="mt-10">
        <h2 className="text-lg font-semibold">Recommendations</h2>
        {recommendations.length === 0
          ? <p className="mt-3 text-sm text-muted-foreground">There are none yet. Add one from the published report it follows from.</p>
          : (
            <RecommendationList
              items={recommendations} reports="/prudent/reports"
              steps={({ id, status }, textId) => <ResetOnHide><RecommendationSteps id={id} status={status} describedBy={textId} /></ResetOnHide>}
            />
          )}
      </section>
      <section className="mt-10">
        <h2 className="text-lg font-semibold">History</h2>
        <AuditTimeline entries={history.entries} />
        {history.total > history.entries.length && (
          <p className="mt-4 text-sm"><TextLink href={`/prudent/audit?transaction=${transaction.id}`}>See all {history.total} entries</TextLink></p>
        )}
      </section>
    </>
  );
}

function Repayments({ transaction }: { transaction: Transaction }) {
  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">Repayments</h2>
        {transaction.outstanding > 0
          ? <Button asChild variant="outline"><Link href={`/prudent/transactions/${transaction.id}/repayments/new`}>Record a repayment</Link></Button>
          : <p className="text-sm text-muted-foreground">Fully repaid</p>}
      </div>
      <RepaymentHistory
        transaction={transaction} showRecorder
        correct={(id) => <TextLink href={`/prudent/transactions/${transaction.id}/repayments/${id}/reverse`}>Reverse</TextLink>}
      />
    </section>
  );
}

function Reports({ transaction, reports }: { transaction: Transaction; reports: ListedReport[] }) {
  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-lg font-semibold">Monitoring reports</h2>
        <Button asChild variant="outline"><Link href={`/prudent/transactions/${transaction.id}/reports/new`}>New report</Link></Button>
      </div>
      {reports.length === 0
        ? <p className="mt-3 text-sm text-muted-foreground">There are no reports yet. The verified volume is set when the first one is published.</p>
        : (
          <Table label="Monitoring reports">
            <thead><tr><Th>Report</Th><Th>Status</Th><Th amount>Volume in report</Th><Th>Drafted</Th><Th>Published</Th></tr></thead>
            <tbody>
              {reports.map((report) => (
                <tr key={report.id}>
                  <Td><TextLink href={`/prudent/reports/${report.id}`} className="block max-w-80 truncate font-medium">{report.summary || "No summary"}</TextLink></Td>
                  <Td><ReportStatus status={report.status} /></Td>
                  <Td amount>
                    {report.reportedVolume === null ? "Not measured" : formatVolume(report.reportedVolume, transaction.unit)}
                    <span className="block text-muted-foreground">
                      {report.id === transaction.verifiedReportId ? "Current verified volume"
                        : report.status !== "published" && report.reportedVolume !== null && "Not counted"}
                    </span>
                  </Td>
                  <Td>{formatDate(report.createdAt)}</Td>
                  <Td>{report.publishedAt ? formatDate(report.publishedAt) : <span className="text-muted-foreground">Not yet</span>}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
    </section>
  );
}
