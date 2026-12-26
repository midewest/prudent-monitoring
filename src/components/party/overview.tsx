import { Figures } from "@/components/figures";
import { OpenAlerts, TransactionTable } from "@/components/portfolio-tables";
import { Table, Td, Th } from "@/components/table";
import { TextLink } from "@/components/text-link";
import { listAlerts } from "@/lib/alerts/data";
import { portfolioTotals } from "@/lib/calculations";
import { formatDate, formatVolume } from "@/lib/format";
import { latestReports } from "@/lib/reports/data";
import { listTransactions } from "@/lib/transactions/data";

/** The two kinds of organisation Prudent reports to. Their pages are the same records, read-only. */
export type Party = "investor" | "investee";

/** A dashboard of whatever row-level security lets this organisation see: its own transactions. */
export async function PartyOverview({ role }: { role: Party }) {
  const [transactions, alerts, reports] = await Promise.all([listTransactions(), listAlerts("open"), latestReports(5)]);
  const investee = role === "investee";
  return (
    <>
      <h1 className="text-2xl font-semibold">{investee ? "Your transactions" : "Your portfolio"}</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
        Volumes and risk alerts come only from reports that Prudent has verified and published.
      </p>
      <div className="mt-6"><Figures {...portfolioTotals(transactions)} received={investee} /></div>
      {transactions.length === 0
        ? <p className="mt-8 text-sm text-muted-foreground">There are no transactions for your organisation yet.</p>
        : (
          <>
            <OpenAlerts alerts={alerts} transactions={transactions} area={`/${role}`} />
            <TransactionTable transactions={transactions} viewer={role} />
            <section className="mt-10">
              <h2 className="text-lg font-semibold">Latest monitoring reports</h2>
              {reports.length === 0
                ? <p className="mt-3 text-sm text-muted-foreground">No reports have been published yet.</p>
                : (
                  <Table label="Latest monitoring reports">
                    <thead><tr><Th>Report</Th><Th>Transaction</Th><Th amount>Verified volume</Th><Th>Published</Th></tr></thead>
                    <tbody>
                      {reports.map((report) => {
                        const transaction = transactions.find((t) => t.id === report.transactionId);
                        return (
                          <tr key={report.id}>
                            <Td><TextLink href={`/${role}/reports/${report.id}`} className="block max-w-80 truncate font-medium">{report.summary || "No summary"}</TextLink></Td>
                            <Td>{transaction && (investee ? transaction.commodity : `${transaction.investee.name}, ${transaction.commodity}`)}</Td>
                            <Td amount>{report.reportedVolume === null ? "Not measured" : formatVolume(report.reportedVolume, transaction?.unit ?? "")}</Td>
                            <Td>{report.publishedAt && formatDate(report.publishedAt)}</Td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </Table>
                )}
            </section>
          </>
        )}
    </>
  );
}
