import { notFound } from "next/navigation";
import { amendmentLabel } from "@/components/amendment-notice";
import { DealPrices } from "@/components/deal-prices";
import { MarketReferencePanel } from "@/components/market-reference";
import { MilestonesPanel } from "@/components/milestones";
import { PageHeader } from "@/components/page-header";
import { Columns, Panel, Quiet } from "@/components/panel";
import { Position } from "@/components/position";
import { ProcurementPanel } from "@/components/procurement-panel";
import { RecommendationList } from "@/components/recommendation-list";
import { RepaymentHistory } from "@/components/repayment-history";
import { RiskAlerts } from "@/components/risk-alerts";
import { Table, Td, Th, Tr } from "@/components/table";
import { TextLink } from "@/components/text-link";
import { InvesteeFacts, TransactionFacts, WhoHasAccess } from "@/components/transaction-facts";
import { Timeline } from "@/components/timeline";
import { listAlerts } from "@/lib/alerts/data";
import { formatDate, formatVolume } from "@/lib/format";
import { transactionHistory } from "@/lib/history";
import { listMilestones } from "@/lib/milestones/data";
import { getMarkets } from "@/lib/prices/data";
import { marketFor } from "@/lib/prices/deal";
import { listRecommendations } from "@/lib/recommendations/data";
import { listReports } from "@/lib/reports/data";
import { getTransaction } from "@/lib/transactions/data";
import type { Party } from "./overview";

/** One transaction, read-only. Someone else's is "not found", because row-level security returns nothing. */
export async function PartyTransaction({ role, id }: { role: Party; id: string }) {
  const transaction = await getTransaction(id);
  if (!transaction) notFound();
  const [reports, alerts, recommendations, milestones, markets] = await Promise.all([
    listReports(transaction.id), listAlerts({ transactionId: transaction.id }), listRecommendations({ transaction_id: transaction.id }), listMilestones([transaction]),
    getMarkets([transaction.commodity]),
  ]);

  const { investee, investor, commodity, unit } = transaction;
  const own = role === "investee", market = marketFor(markets, commodity);
  return (
    <>
      <PageHeader back={{ href: `/${role}`, label: own ? "Your transactions" : "Your portfolio" }} title={own ? commodity : investee.name}>
        {own ? `Financed by ${investor.name}` : commodity}
      </PageHeader>
      <div className="mt-7 grid gap-6 lg:grid-cols-2">
        <Position deployed={transaction.capitalDeployed} repaid={transaction.repaid} outstanding={transaction.outstanding} received={own} />
        <ProcurementPanel transaction={transaction} />
      </div>
      <Columns
        main={(
          <>
            <RiskAlerts
              alerts={alerts} transaction={transaction}
              source={(alert) => <TextLink href={`/${role}/reports/${alert.reportId}`}>See the report</TextLink>}
            />
            <MilestonesPanel transaction={transaction} milestones={milestones} reports={`/${role}/reports`} />
            <DealPrices transaction={transaction} market={market} />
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
                          <Td fill>
                            <TextLink href={`/${role}/reports/${report.id}`} className="block truncate font-medium">{report.summary || "No summary"}</TextLink>
                            <span className="block text-muted-foreground empty:hidden">{amendmentLabel(report, reports)}</span>
                          </Td>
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
                items={transactionHistory({ transaction, reports, alerts, recommendations, milestones }).map(({ text, reportId, ...event }) => ({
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
            {own && <WhoHasAccess investor={investor.name} />}
            <TransactionFacts transaction={transaction} />
            <InvesteeFacts investee={investee} title={own ? "Your profile" : `About ${investee.name}`} />
            <MarketReferencePanel commodity={commodity} market={market} />
          </>
        )}
      />
    </>
  );
}
