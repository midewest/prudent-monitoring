import { amendmentLabel } from "@/components/amendment-notice";
import { CommodityExposure } from "@/components/commodity-exposure";
import { MilestonesToWatch } from "@/components/milestones";
import { PageHeader } from "@/components/page-header";
import { Panel, Quiet } from "@/components/panel";
import { OpenAlerts, TransactionTable } from "@/components/portfolio-tables";
import { nameFor, OutstandingByTransaction, Position } from "@/components/position";
import { TextLink } from "@/components/text-link";
import { listAlerts } from "@/lib/alerts/data";
import { portfolioTotals } from "@/lib/calculations";
import { formatDate, formatVolume } from "@/lib/format";
import { listMilestones } from "@/lib/milestones/data";
import { getMarkets } from "@/lib/prices/data";
import { latestReports } from "@/lib/reports/data";
import { listTransactions } from "@/lib/transactions/data";

/** The two kinds of organisation Prudent reports to. Their pages are the same records, read-only. */
export type Party = "investor" | "investee";

/** A dashboard of whatever row-level security lets this organisation see: its own transactions. */
export async function PartyOverview({ role }: { role: Party }) {
  const [transactions, alerts, reports] = await Promise.all([listTransactions(), listAlerts("open"), latestReports(5)]);
  const investee = role === "investee";
  const [milestones, markets] = await Promise.all([listMilestones(transactions), getMarkets(transactions.map((t) => t.commodity))]);
  const empty = transactions.length === 0;
  const area = `/${role}` as const;
  return (
    <>
      <PageHeader title={investee ? "Your transactions" : "Your portfolio"}>
        Verified volumes come only from reports that Prudent has verified and published. Reference prices come from published market data.
      </PageHeader>
      <div className="mt-7">
        <Position {...portfolioTotals(transactions)} received={investee}>{!empty && <OutstandingByTransaction transactions={transactions} area={area} />}</Position>
      </div>
      {empty
        ? <Quiet className="mt-8">There are no transactions for your organisation yet.</Quiet>
        : (
          <>
            <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
              <OpenAlerts alerts={alerts} transactions={transactions} area={area} />
              <Panel title="Latest monitoring reports">
                {reports.length === 0
                  ? <Quiet>No reports have been published yet.</Quiet>
                  : (
                    <ul className="-my-3.5 text-sm">
                      {reports.map((report) => {
                        const transaction = transactions.find((t) => t.id === report.transactionId);
                        return (
                          <li key={report.id} className="border-b py-3.5 last:border-b-0">
                            <TextLink href={`${area}/reports/${report.id}`} className="line-clamp-2 font-medium">{report.summary || "No summary"}</TextLink>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {amendmentLabel(report, reports).replace(/.$/, "$&. ")}{transaction && `${nameFor(area, transaction)}. `}
                              {report.reportedVolume === null ? "Not measured" : `${formatVolume(report.reportedVolume, transaction?.unit ?? "")} verified`}
                              {report.publishedAt && `, published ${formatDate(report.publishedAt)}`}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  )}
              </Panel>
            </div>
            {!investee && <CommodityExposure transactions={transactions} markets={markets} />}
            <MilestonesToWatch milestones={milestones} transactions={transactions} area={area} />
            <TransactionTable transactions={transactions} viewer={role} />
          </>
        )}
    </>
  );
}
