import { notFound } from "next/navigation";
import { MarketReferencePanel } from "@/components/market-reference";
import { PageHeader } from "@/components/page-header";
import { Columns, Panel, Quiet } from "@/components/panel";
import { Position } from "@/components/position";
import { ProcurementPanel } from "@/components/procurement-panel";
import { RecommendationList } from "@/components/recommendation-list";
import { RepaymentHistory } from "@/components/repayment-history";
import { RiskAlerts } from "@/components/risk-alerts";
import { Table, Td, Th, Tr } from "@/components/table";
import { TextLink } from "@/components/text-link";
import { Timeline } from "@/components/timeline";
import { listAlerts } from "@/lib/alerts/data";
import { formatDate, formatPercent, formatVolume } from "@/lib/format";
import { transactionHistory } from "@/lib/history";
import { listRecommendations } from "@/lib/recommendations/data";
import { listReports } from "@/lib/reports/data";
import { getTransaction } from "@/lib/transactions/data";
import type { Party } from "./overview";

/** One transaction, read-only. Someone else's is "not found", because row-level security returns nothing. */
export async function PartyTransaction({ role, id }: { role: Party; id: string }) {
  const transaction = await getTransaction(id);
  if (!transaction) notFound();
  const [reports, alerts, recommendations] = await Promise.all([
    listReports(transaction.id), listAlerts({ transactionId: transaction.id }), listRecommendations({ transaction_id: transaction.id }),
  ]);

  const { investee, commodity, unit } = transaction;
  const own = role === "investee";
  return (
    <>
      <PageHeader back={{ href: `/${role}`, label: own ? "Your transactions" : "Your portfolio" }} title={own ? commodity : investee.name}>
        {own ? undefined : commodity}
      </PageHeader>
      <div className="mt-7 grid gap-6 lg:grid-cols-2">
        <Position deployed={transaction.capitalDeployed} repaid={transaction.repaid} outstanding={transaction.outstanding} received={own} />
        <ProcurementPanel transaction={transaction} />
      </div>
      <Columns
        main={(
          <>
            <RiskAlerts
              alerts={alerts}
              none={transaction.expectedVolume === null
                ? "No expected volume is set, so shortfalls aren't monitored."
                : `No alert is open. One is raised when verified procurement falls more than ${formatPercent(transaction.thresholdPct)} short of the expected volume.`}
              source={(alert) => <TextLink href={`/${role}/reports/${alert.reportId}`}>See the report</TextLink>}
            />
            <Panel title="Repayments" flush><RepaymentHistory transaction={transaction} /></Panel>
            <Panel title="Monitoring reports" flush>
              {reports.length === 0
                ? <Quiet className="px-5 py-5 sm:px-6">No reports have been published yet.</Quiet>
                : (
                  <Table label="Monitoring reports">
                    <thead><Tr><Th>Report</Th><Th amount>Verified volume</Th><Th>Published</Th></Tr></thead>
                    <tbody>
                      {reports.map((report) => (
                        <Tr key={report.id}>
                          <Td><TextLink href={`/${role}/reports/${report.id}`} className="block max-w-96 truncate font-medium max-sm:max-w-full">{report.summary || "No summary"}</TextLink></Td>
                          <Td amount label="Verified volume">
                            <span>
                              {report.reportedVolume === null ? "Not measured" : formatVolume(report.reportedVolume, unit)}
                              {report.id === transaction.verifiedReportId && <span className="block text-muted-foreground">Current</span>}
                            </span>
                          </Td>
                          <Td label="Published">{report.publishedAt && formatDate(report.publishedAt)}</Td>
                        </Tr>
                      ))}
                    </tbody>
                  </Table>
                )}
            </Panel>
            <Panel title="History">
              <Timeline
                items={transactionHistory({ transaction, reports, alerts, recommendations }).map(({ text, reportId, ...event }) => ({
                  ...event, record: reportId ? <TextLink href={`/${role}/reports/${reportId}`}>{text}</TextLink> : text,
                }))}
              />
            </Panel>
          </>
        )}
        side={(
          <>
            <Panel title="Recommendations">
              {recommendations.length === 0
                ? <Quiet>Prudent hasn&apos;t made any recommendations.</Quiet>
                : <RecommendationList items={recommendations} reports={`/${role}/reports`} />}
            </Panel>
            <MarketReferencePanel commodity={commodity} />
          </>
        )}
      />
    </>
  );
}
