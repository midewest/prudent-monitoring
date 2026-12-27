import { notFound } from "next/navigation";
import { AmendmentNotice } from "@/components/amendment-notice";
import { EvidenceLink } from "@/components/evidence-link";
import { Fact, Facts } from "@/components/facts";
import { Findings } from "@/components/findings";
import { PageHeader } from "@/components/page-header";
import { Columns, Panel, Quiet } from "@/components/panel";
import { RecommendationList } from "@/components/recommendation-list";
import { formatDate, formatVolume } from "@/lib/format";
import { listRecommendations } from "@/lib/recommendations/data";
import { amendmentsOf } from "@/lib/reports/amendments";
import { getReport, listReports } from "@/lib/reports/data";
import { getTransaction } from "@/lib/transactions/data";
import type { Party } from "./overview";

/** One published report, read-only. A draft is "not found", because row-level security returns nothing. */
export async function PartyReport({ role, id }: { role: Party; id: string }) {
  const report = await getReport(id);
  const transaction = report && await getTransaction(report.transactionId);
  if (!transaction) notFound();
  const [recommendations, reports] = await Promise.all([listRecommendations({ report_id: report.id }), listReports(transaction.id)]);

  const { unit, expectedVolume, commodity, investee } = transaction;
  return (
    <>
      <PageHeader back={{ href: `/${role}/transactions/${transaction.id}`, label: role === "investee" ? commodity : investee.name }} title={report.amendsId ? "Amended monitoring report" : "Monitoring report"}>
        {role === "investor" ? commodity : undefined}
      </PageHeader>
      <AmendmentNotice {...amendmentsOf(report, reports)} reason={report.amendmentReason} reports={`/${role}/reports`} />
      <Columns
        main={(
          <>
            <Findings summary={report.summary} findings={report.findings} />
            <Panel title="Evidence">
              {report.evidence.length === 0
                ? <Quiet>No evidence was attached.</Quiet>
                : (
                  <>
                    <ul className="-mt-2 text-sm">{report.evidence.map((file) => <li key={file.id} className="border-b py-3"><EvidenceLink {...file} /></li>)}</ul>
                    <Quiet className="mt-4 text-xs">Prudent keeps a record of who opens each file, and when.</Quiet>
                  </>
                )}
            </Panel>
            <Panel title="Recommendations">
              {recommendations.length === 0
                ? <Quiet>Prudent hasn&apos;t made any recommendations from this report.</Quiet>
                : <RecommendationList items={recommendations} />}
            </Panel>
          </>
        )}
        side={(
          <Facts title="At a glance">
            <Fact label="Verified volume">
              {report.reportedVolume === null ? "Not measured" : formatVolume(report.reportedVolume, unit)}
              {report.reportedVolume !== null && transaction.verifiedReportId !== report.id && <span className="block text-muted-foreground">Another report has replaced this figure</span>}
            </Fact>
            <Fact label="Expected volume now">{expectedVolume === null ? "Not set" : formatVolume(expectedVolume, unit)}</Fact>
            {report.verified && <Fact label="Verified by Prudent">{formatDate(report.verified.at)}</Fact>}
            {report.published && <Fact label="Published">{formatDate(report.published.at)}</Fact>}
          </Facts>
        )}
      />
    </>
  );
}
