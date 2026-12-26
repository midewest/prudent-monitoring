import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AuditTimeline } from "@/app/prudent/audit-timeline";
import { RecommendationSteps } from "@/app/prudent/recommendation-forms";
import { Fact, Facts } from "@/components/facts";
import { PlusIcon } from "@/components/icons";
import { MarketReferencePanel } from "@/components/market-reference";
import { PageHeader } from "@/components/page-header";
import { PageLoading } from "@/components/page-loading";
import { Columns, Panel, Quiet } from "@/components/panel";
import { Position } from "@/components/position";
import { ProcurementPanel } from "@/components/procurement-panel";
import { RecommendationList } from "@/components/recommendation-list";
import { RepaymentHistory } from "@/components/repayment-history";
import { ReportStatus } from "@/components/report-status";
import { ResetOnHide } from "@/components/reset-on-hide";
import { RiskAlerts } from "@/components/risk-alerts";
import { Table, Td, Th, Tr } from "@/components/table";
import { TextLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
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

  const { id, investee, investor, commodity, outstanding } = transaction;
  return (
    <>
      <PageHeader
        back={{ href: "/prudent", label: "Portfolio overview" }} title={investee.name}
        actions={(
          <>
            {outstanding > 0 && <Button asChild variant="outline"><Link href={`/prudent/transactions/${id}/repayments/new`}>Record a repayment</Link></Button>}
            <Button asChild><Link href={`/prudent/transactions/${id}/reports/new`}><PlusIcon />New report</Link></Button>
          </>
        )}
      >
        {`${commodity}, financed by ${investor.name}`}
      </PageHeader>
      <div className="mt-7 grid gap-6 lg:grid-cols-2">
        <Position deployed={transaction.capitalDeployed} repaid={transaction.repaid} outstanding={outstanding} />
        <ProcurementPanel transaction={transaction} terms={<TextLink href={`/prudent/transactions/${id}/terms`} className="block font-normal">Change monitoring terms</TextLink>} />
      </div>
      <Columns
        main={(
          <>
            <RiskAlerts
              alerts={alerts}
              none={transaction.expectedVolume === null
                ? "No expected volume is set, so shortfalls can't be monitored."
                : `No alert is open. One is raised when verified procurement falls more than ${formatPercent(transaction.thresholdPct)} short of the expected volume.`}
              source={(alert) => <TextLink href={`/prudent/reports/${alert.reportId}`}>See the report</TextLink>}
            />
            <Panel title="Repayments" flush action={outstanding > 0 ? undefined : <Badge variant="good">Fully repaid</Badge>}>
              <RepaymentHistory
                transaction={transaction} showRecorder
                correct={(entry) => <TextLink href={`/prudent/transactions/${id}/repayments/${entry}/reverse`}>Reverse</TextLink>}
              />
            </Panel>
            <Reports transaction={transaction} reports={reports} />
            <Panel title="Recommendations">
              {recommendations.length === 0
                ? <Quiet>There are none yet. Add one from the published report it follows from.</Quiet>
                : (
                  <RecommendationList
                    items={recommendations} reports="/prudent/reports"
                    steps={({ id, status }, textId) => <ResetOnHide><RecommendationSteps id={id} status={status} describedBy={textId} /></ResetOnHide>}
                  />
                )}
            </Panel>
            <Panel title="History" action={history.total > history.entries.length && <TextLink href={`/prudent/audit?transaction=${id}`} className="text-sm">See all {history.total} entries</TextLink>}>
              <AuditTimeline entries={history.entries} />
            </Panel>
          </>
        )}
        side={(
          <>
            <Facts title="Assignment">
              <Fact label="Investee">{investee.name}</Fact>
              <Fact label="Investor">{investor.name}</Fact>
              <Fact label="Commodity">{commodity}</Fact>
              <Fact label="Created">{formatDate(transaction.createdAt)}</Fact>
            </Facts>
            <MarketReferencePanel commodity={commodity}>
              <TextLink href="/prudent/prices" className="mt-3 block text-sm">See all market references</TextLink>
            </MarketReferencePanel>
          </>
        )}
      />
    </>
  );
}

function Reports({ transaction, reports }: { transaction: Transaction; reports: ListedReport[] }) {
  return (
    <Panel title="Monitoring reports" flush>
      {reports.length === 0
        ? <Quiet className="px-5 py-5 sm:px-6">There are no reports yet. The verified volume is set when the first one is published.</Quiet>
        : (
          <Table label="Monitoring reports">
            <thead><Tr><Th>Report</Th><Th>Status</Th><Th amount>Volume in report</Th><Th>Published</Th></Tr></thead>
            <tbody>
              {reports.map((report) => (
                <Tr key={report.id}>
                  <Td>
                    <TextLink href={`/prudent/reports/${report.id}`} className="block max-w-72 truncate font-medium max-sm:max-w-full">{report.summary || "No summary"}</TextLink>
                    <span className="block text-muted-foreground">Drafted {formatDate(report.createdAt)}</span>
                  </Td>
                  <Td label="Status"><ReportStatus status={report.status} /></Td>
                  <Td amount label="Volume in report">
                    <span>
                      {report.reportedVolume === null ? "Not measured" : formatVolume(report.reportedVolume, transaction.unit)}
                      <span className="block text-muted-foreground">
                        {report.id === transaction.verifiedReportId ? "Current verified volume"
                          : report.status !== "published" && report.reportedVolume !== null && "Not counted"}
                      </span>
                    </span>
                  </Td>
                  <Td label="Published">{report.publishedAt ? formatDate(report.publishedAt) : <span className="text-muted-foreground">Not yet</span>}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
    </Panel>
  );
}
