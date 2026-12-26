import { notFound } from "next/navigation";
import { Fact, Facts } from "@/components/facts";
import { Figures } from "@/components/figures";
import { MarketReferencePanel } from "@/components/market-reference";
import { ProcurementStatus } from "@/components/procurement-status";
import { RecommendationList } from "@/components/recommendation-list";
import { RepaymentHistory } from "@/components/repayment-history";
import { RiskAlerts } from "@/components/risk-alerts";
import { Table, Td, Th } from "@/components/table";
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

  const { investee, commodity, unit, expectedVolume, verifiedVolume } = transaction;
  return (
    <>
      <TextLink href={`/${role}`} className="text-sm">{role === "investee" ? "Your transactions" : "Your portfolio"}</TextLink>
      <h1 className="mt-3 text-2xl font-semibold">{role === "investee" ? commodity : investee.name}</h1>
      {role === "investor" && <p className="mt-1 text-muted-foreground">{commodity}</p>}
      <div className="mt-6">
        <Figures deployed={transaction.capitalDeployed} repaid={transaction.repaid} outstanding={transaction.outstanding} received={role === "investee"} />
      </div>
      <RiskAlerts
        alerts={alerts}
        none={expectedVolume === null
          ? "No expected volume is set, so shortfalls aren't monitored."
          : `No alert is open. One is raised when verified procurement falls more than ${formatPercent(transaction.thresholdPct)} short of the expected volume.`}
        source={(alert) => <TextLink href={`/${role}/reports/${alert.reportId}`}>See the report</TextLink>}
      />
      <div className="mt-10 max-w-2xl">
        <Facts title="Procurement">
          <Fact label="Expected volume">{expectedVolume === null ? "Not set" : formatVolume(expectedVolume, unit)}</Fact>
          <Fact label="Verified volume">{verifiedVolume === null ? "No published report yet" : formatVolume(verifiedVolume, unit)}</Fact>
          <Fact label="Result"><ProcurementStatus procurement={transaction.procurement} /></Fact>
          <Fact label="Alert threshold">Shortfall above {formatPercent(transaction.thresholdPct)}</Fact>
        </Facts>
      </div>
      <section className="mt-10">
        <h2 className="text-lg font-semibold">Repayments</h2>
        <RepaymentHistory transaction={transaction} />
      </section>
      <MarketReferencePanel commodity={commodity} />
      <section className="mt-10">
        <h2 className="text-lg font-semibold">Monitoring reports</h2>
        {reports.length === 0
          ? <p className="mt-3 text-sm text-muted-foreground">No reports have been published yet.</p>
          : (
            <Table label="Monitoring reports">
              <thead><tr><Th>Report</Th><Th amount>Verified volume</Th><Th>Published</Th></tr></thead>
              <tbody>
                {reports.map((report) => (
                  <tr key={report.id}>
                    <Td><TextLink href={`/${role}/reports/${report.id}`} className="block max-w-80 truncate font-medium">{report.summary || "No summary"}</TextLink></Td>
                    <Td amount>
                      {report.reportedVolume === null ? "Not measured" : formatVolume(report.reportedVolume, unit)}
                      {report.id === transaction.verifiedReportId && <span className="block text-muted-foreground">Current</span>}
                    </Td>
                    <Td>{report.publishedAt && formatDate(report.publishedAt)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
      </section>
      <section className="mt-10">
        <h2 className="text-lg font-semibold">Recommendations</h2>
        {recommendations.length === 0
          ? <p className="mt-3 text-sm text-muted-foreground">Prudent hasn&apos;t made any recommendations.</p>
          : <RecommendationList items={recommendations} reports={`/${role}/reports`} />}
      </section>
      <section className="mt-10">
        <h2 className="text-lg font-semibold">History</h2>
        <Timeline
          items={transactionHistory({ transaction, reports, alerts, recommendations }).map(({ text, reportId, ...event }) => ({
            ...event, record: reportId ? <TextLink href={`/${role}/reports/${reportId}`}>{text}</TextLink> : text,
          }))}
        />
      </section>
    </>
  );
}
