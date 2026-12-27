import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { NewRecommendation, RecommendationSteps } from "@/app/prudent/recommendation-forms";
import { AmendmentNotice } from "@/components/amendment-notice";
import { Fact, Facts } from "@/components/facts";
import { Findings } from "@/components/findings";
import { PageHeader } from "@/components/page-header";
import { PageLoading } from "@/components/page-loading";
import { Columns, Panel, Quiet } from "@/components/panel";
import { RecommendationList } from "@/components/recommendation-list";
import { ReportStatus } from "@/components/report-status";
import { ResetOnHide } from "@/components/reset-on-hide";
import { ReportStages } from "@/components/report-stages";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/access";
import { alertEffect } from "@/lib/alerts/effect";
import { deviationPct, procurement } from "@/lib/calculations";
import { formatDate, formatPercent, formatVolume } from "@/lib/format";
import { listRecommendations } from "@/lib/recommendations/data";
import { amendmentsOf, setsVolume } from "@/lib/reports/amendments";
import { getReport, listReports, type ListedReport, type Report } from "@/lib/reports/data";
import { getTransaction, type Transaction } from "@/lib/transactions/data";
import { EvidenceList, EvidenceUpload } from "./evidence";
import { Steps } from "./steps";

export const metadata: Metadata = { title: "Monitoring report" };

export default function ReportPage({ params }: PageProps<"/prudent/reports/[id]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Details params={params} />
    </Suspense>
  );
}

async function Details({ params }: Pick<PageProps<"/prudent/reports/[id]">, "params">) {
  await requireRole("prudent");
  const report = await getReport((await params).id);
  const transaction = report && await getTransaction(report.transactionId);
  if (!transaction) notFound();
  const [recommendations, reports] = await Promise.all([listRecommendations({ report_id: report.id }), listReports(transaction.id)]);
  const amendments = amendmentsOf(report, reports);

  const { unit, expectedVolume, verifiedVolume, investee, investor } = transaction;
  const { status, reportedVolume } = report;
  return (
    <>
      <PageHeader back={{ href: `/prudent/transactions/${transaction.id}`, label: investee.name }} title={report.amendsId ? "Amended monitoring report" : "Monitoring report"} status={<ReportStatus status={status} />}>
        {`${transaction.commodity}, financed by ${investor.name}`}
      </PageHeader>
      <AmendmentNotice {...amendments} reason={report.amendmentReason} reports="/prudent/reports" />

      <section className="panel mt-7 grid gap-x-10 gap-y-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center" aria-label="Next step">
        <ReportStages status={status} />
        <div className="lg:border-l lg:pl-10">
          <p className="max-w-[68ch] text-sm">{NEXT_STEP[status](transaction)}</p>
          {status === "published" && !amendments.correctedBy && (
            <Button asChild variant="outline" className="mt-4"><Link href={`/prudent/transactions/${transaction.id}/reports/new?amends=${report.id}`}>Amend this report</Link></Button>
          )}
          {status !== "published" && (
            <div className="mt-4">
              <ResetOnHide>
                <Steps id={report.id} version={report.version} status={status} publishing={<Consequences {...{ report, transaction, reports }} />}>
                  {status === "draft" && <Button asChild variant="outline"><Link href={`/prudent/reports/${report.id}/edit`}>Edit draft</Link></Button>}
                </Steps>
              </ResetOnHide>
            </div>
          )}
        </div>
      </section>

      <Columns
        main={(
          <>
            <Findings summary={report.summary} findings={report.findings} />
            <Panel title="Evidence">
              <ResetOnHide>
                <EvidenceList files={report.evidence} editable={status === "draft"} />
                {status === "draft" && <EvidenceUpload report={report.id} />}
              </ResetOnHide>
              {status === "verified" && <Quiet className="mt-4">Evidence is fixed once a report is verified. Return it to draft to change it.</Quiet>}
            </Panel>
            <Panel title="Recommendations">
              {status !== "published"
                ? <Quiet>Recommendations can be added once this report is published.</Quiet>
                : (
                  <>
                    {recommendations.length > 0 && (
                      <div className="mb-6 border-b pb-6">
                        <RecommendationList
                          items={recommendations}
                          steps={({ id, status }, textId) => <ResetOnHide><RecommendationSteps id={id} status={status} describedBy={textId} /></ResetOnHide>}
                        />
                      </div>
                    )}
                    <ResetOnHide>
                      <NewRecommendation id={randomUUID()} transaction={transaction.id} report={report.id} readers={`${investor.name} and ${investee.name}`} />
                    </ResetOnHide>
                  </>
                )}
            </Panel>
          </>
        )}
        side={(
          <>
            <Facts title="Procurement">
              <Fact label={VOLUME_LABEL[status]}>
                {reportedVolume === null ? "Not measured" : formatVolume(reportedVolume, unit)}
              </Fact>
              <Fact label="Expected volume">{expectedVolume === null ? "Not set" : formatVolume(expectedVolume, unit)}</Fact>
              {reportedVolume !== null && expectedVolume !== null && (
                <Fact label="Against expected">{against(deviationPct(expectedVolume, reportedVolume))}</Fact>
              )}
              <Fact label="Verified volume on the transaction">
                {verifiedVolume === null ? "None yet" : formatVolume(verifiedVolume, unit)}
                {status === "published" && reportedVolume !== null && (
                  <span className="block text-muted-foreground">
                    {transaction.verifiedReportId === report.id ? "From this report" : "From another report"}
                  </span>
                )}
              </Fact>
            </Facts>
            <Facts title="Sign-off">
              <Fact label="Drafted">{signed(report.created)}</Fact>
              <Fact label="Verified">{report.verified ? signed(report.verified) : "Not yet"}</Fact>
              <Fact label="Published">{report.published ? signed(report.published) : "Not yet"}</Fact>
            </Facts>
          </>
        )}
      />
    </>
  );
}

const VOLUME_LABEL: Record<Report["status"], string> = {
  draft: "Reported volume, not yet verified",
  verified: "Reported volume, not yet published",
  published: "Volume in this report",
};
const NEXT_STEP: Record<Report["status"], (transaction: Transaction) => string> = {
  draft: () => "Only Prudent can see this draft. Check the figures and evidence below, then verify the report. Verifying doesn't publish it.",
  verified: ({ investor, investee }) => `Verified, and still visible only to Prudent. Publishing shares it with ${investor.name} and ${investee.name}.`,
  published: ({ investor, investee }) => `Shared with ${investor.name} and ${investee.name}. A published report can't be changed. To correct it, publish an amendment that links back to it.`,
};

/** What publishing will do, in figures, before it is confirmed. */
function Consequences({ report, transaction, reports }: { report: Report; transaction: Transaction; reports: ListedReport[] }) {
  const { unit, verifiedVolume, investor, investee } = transaction;
  // An amendment to a report that a newer measurement has replaced corrects the record and moves nothing else.
  const after = setsVolume(report, reports, transaction.verifiedReportId) ? report.reportedVolume : null;
  const alert = after !== null && alertEffect(transaction.procurement, procurement(transaction.expectedVolume, after, transaction.thresholdPct));
  const files = report.evidence.length;
  return (
    <>
      <p>
        {after === null && report.reportedVolume !== null ? "A newer report has measured these goods since the one this amends, so the verified volume stays as it is."
          : after === null ? "This report has no measurement, so the verified volume stays as it is."
          : verifiedVolume === null ? <>The verified volume will be set to <strong className="text-foreground">{formatVolume(after, unit)}</strong>.</>
          : after === verifiedVolume ? <>The verified volume stays at <strong className="text-foreground">{formatVolume(after, unit)}</strong>, now from this report.</>
          : <>The verified volume will change from {formatVolume(verifiedVolume, unit)} to <strong className="text-foreground">{formatVolume(after, unit)}</strong>.</>}
      </p>
      {alert && <p>{alert}</p>}
      <p>
        {investor.name} and {investee.name} will be able to see the report
        {files > 0 && ` and its ${files === 1 ? "evidence file" : `${files} evidence files`}`}. This can&apos;t be undone.
      </p>
    </>
  );
}

const signed = ({ by, at }: { by: string | null; at: string }) => (by ? `${by}, ${formatDate(at)}` : formatDate(at));
const against = (shortfall: number) =>
  shortfall > 0 ? `${formatPercent(shortfall)} below` : shortfall < 0 ? `${formatPercent(-shortfall)} above` : "As expected";
