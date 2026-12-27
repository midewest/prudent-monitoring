import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AuditTimeline } from "@/app/prudent/audit-timeline";
import { MilestoneSteps } from "@/app/prudent/milestone-steps";
import { RecommendationSteps } from "@/app/prudent/recommendation-forms";
import { PlusIcon } from "@/components/icons";
import { amendmentLabel } from "@/components/amendment-notice";
import { DealPrices } from "@/components/deal-prices";
import { MarketReferencePanel } from "@/components/market-reference";
import { MilestonesPanel } from "@/components/milestones";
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
import { TransactionFacts } from "@/components/transaction-facts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { listAlerts } from "@/lib/alerts/data";
import { listAudit } from "@/lib/audit/data";
import { requireRole } from "@/lib/auth/access";
import { formatDate, formatVolume } from "@/lib/format";
import { listMilestones } from "@/lib/milestones/data";
import { getMarkets } from "@/lib/prices/data";
import { marketFor } from "@/lib/prices/deal";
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
  const [reports, alerts, recommendations, history, milestones, markets] = await Promise.all([
    listReports(transaction.id), listAlerts({ transactionId: transaction.id }), listRecommendations({ transaction_id: transaction.id }),
    listAudit({ transactionId: transaction.id, size: 5 }), listMilestones([transaction]), getMarkets([transaction.commodity]),
  ]);

  const { id, investee, investor, commodity, outstanding } = transaction;
  const market = marketFor(markets, commodity);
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
        tables
        main={(
          <>
            <RiskAlerts
              alerts={alerts} transaction={transaction}
              source={(alert) => <TextLink href={`/prudent/reports/${alert.reportId}`}>See the report</TextLink>}
            />
            <MilestonesPanel
              transaction={transaction} milestones={milestones} reports="/prudent/reports"
              add={<Button asChild variant="outline" size="sm"><Link href={`/prudent/transactions/${id}/milestones/new`}><PlusIcon />Add milestone</Link></Button>}
              steps={(milestone, titleId) => (
                <ResetOnHide>
                  <MilestoneSteps id={milestone.id} transaction={id} status={milestone.status} target={milestone.pct !== null} met={milestone.state === "met"} describedBy={titleId} />
                </ResetOnHide>
              )}
            />
            <DealPrices
              transaction={transaction} market={market}
              action={<TextLink href={`/prudent/transactions/${id}/prices`} className="text-sm">{transaction.prices ? "Change prices" : "Add agreed prices"}</TextLink>}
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
            <TransactionFacts
              transaction={transaction} investee={<TextLink href={`/prudent/investees/${investee.id}`}>{investee.name}</TextLink>}
              action={<TextLink href={`/prudent/transactions/${id}/details`} className="text-sm">Edit details</TextLink>}
            />
            <MarketReferencePanel commodity={commodity} market={market}>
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
                  <Td fill>
                    <TextLink href={`/prudent/reports/${report.id}`} className="block truncate font-medium">{report.summary || "No summary"}</TextLink>
                    <span className="block text-muted-foreground">{[amendmentLabel(report, reports), `Drafted ${formatDate(report.createdAt)}`].filter(Boolean).join(". ")}</span>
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
