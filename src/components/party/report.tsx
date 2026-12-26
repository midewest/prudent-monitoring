import { notFound } from "next/navigation";
import { EvidenceLink } from "@/components/evidence-link";
import { Fact, Facts } from "@/components/facts";
import { RecommendationList } from "@/components/recommendation-list";
import { TextLink } from "@/components/text-link";
import { formatDate, formatVolume } from "@/lib/format";
import { listRecommendations } from "@/lib/recommendations/data";
import { getReport } from "@/lib/reports/data";
import { getTransaction } from "@/lib/transactions/data";
import type { Party } from "./overview";

/** One published report, read-only. A draft is "not found", because row-level security returns nothing. */
export async function PartyReport({ role, id }: { role: Party; id: string }) {
  const report = await getReport(id);
  const transaction = report && await getTransaction(report.transactionId);
  if (!transaction) notFound();
  const recommendations = await listRecommendations({ report_id: report.id });

  const { unit, expectedVolume, commodity, investee } = transaction;
  return (
    <>
      <TextLink href={`/${role}/transactions/${transaction.id}`} className="text-sm">{role === "investee" ? commodity : investee.name}</TextLink>
      <h1 className="mt-3 text-2xl font-semibold">Monitoring report</h1>
      {role === "investor" && <p className="mt-1 text-muted-foreground">{commodity}</p>}
      <div className="mt-8 max-w-2xl">
        <Facts title="At a glance">
          <Fact label="Verified volume">
            {report.reportedVolume === null ? "Not measured" : formatVolume(report.reportedVolume, unit)}
            {report.reportedVolume !== null && transaction.verifiedReportId !== report.id && <span className="block text-muted-foreground">A later report has replaced this figure</span>}
          </Fact>
          <Fact label="Expected volume now">{expectedVolume === null ? "Not set" : formatVolume(expectedVolume, unit)}</Fact>
          {report.verified && <Fact label="Verified by Prudent">{formatDate(report.verified.at)}</Fact>}
          {report.published && <Fact label="Published">{formatDate(report.published.at)}</Fact>}
        </Facts>
        <h2 className="mt-10 text-lg font-semibold">Summary</h2>
        <p className="mt-2 text-sm whitespace-pre-line break-words">{report.summary || <span className="text-muted-foreground">No summary was recorded.</span>}</p>
        <h2 className="mt-6 text-lg font-semibold">Findings</h2>
        <p className="mt-2 text-sm whitespace-pre-line break-words">{report.findings || <span className="text-muted-foreground">No findings were recorded.</span>}</p>
        <h2 className="mt-10 text-lg font-semibold">Evidence</h2>
        {report.evidence.length === 0
          ? <p className="mt-3 text-sm text-muted-foreground">No evidence was attached.</p>
          : (
            <>
              <ul className="mt-3 border-t text-sm">{report.evidence.map((file) => <li key={file.id} className="border-b py-2.5"><EvidenceLink {...file} /></li>)}</ul>
              <p className="mt-3 text-sm text-muted-foreground">Prudent keeps a record of who opens each file, and when.</p>
            </>
          )}
      </div>
      <section className="mt-10">
        <h2 className="text-lg font-semibold">Recommendations</h2>
        {recommendations.length === 0
          ? <p className="mt-3 text-sm text-muted-foreground">Prudent hasn&apos;t made any recommendations from this report.</p>
          : <RecommendationList items={recommendations} />}
      </section>
    </>
  );
}
