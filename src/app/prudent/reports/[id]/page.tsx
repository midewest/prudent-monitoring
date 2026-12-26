import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { NewRecommendation, RecommendationSteps } from "@/app/prudent/recommendation-forms";
import { Fact, Facts } from "@/components/facts";
import { PageLoading } from "@/components/page-loading";
import { RecommendationList } from "@/components/recommendation-list";
import { ReportStatus } from "@/components/report-status";
import { ResetOnHide } from "@/components/reset-on-hide";
import { TextLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/access";
import { alertEffect } from "@/lib/alerts/effect";
import { deviationPct, procurement } from "@/lib/calculations";
import { formatDate, formatPercent, formatVolume } from "@/lib/format";
import { listRecommendations } from "@/lib/recommendations/data";
import { getReport, type Report } from "@/lib/reports/data";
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
  const recommendations = await listRecommendations({ report_id: report.id });

  const { unit, expectedVolume, verifiedVolume, investee, investor } = transaction;
  const { status, reportedVolume } = report;
  return (
    <>
      <TextLink href={`/prudent/transactions/${transaction.id}`} className="text-sm">{investee.name}</TextLink>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">Monitoring report</h1>
        <ReportStatus status={status} />
      </div>
      <p className="mt-1 text-muted-foreground">{transaction.commodity}, financed by {investor.name}</p>

      <section className="mt-6 max-w-2xl rounded-md border p-5" aria-label="Next step">
        <p className="text-sm">{NEXT_STEP[status](transaction)}</p>
        {status !== "published" && (
          <div className="mt-4">
            <ResetOnHide>
              <Steps id={report.id} version={report.version} status={status} publishing={<Consequences {...{ report, transaction }} />}>
                {status === "draft" && <Button asChild variant="outline"><Link href={`/prudent/reports/${report.id}/edit`}>Edit draft</Link></Button>}
              </Steps>
            </ResetOnHide>
          </div>
        )}
      </section>

      <div className="mt-10 grid gap-10 md:grid-cols-2">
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
                {transaction.verifiedReportId === report.id ? "From this report" : "From a later report"}
              </span>
            )}
          </Fact>
        </Facts>
        <Facts title="Sign-off">
          <Fact label="Drafted">{signed(report.created)}</Fact>
          <Fact label="Verified">{report.verified ? signed(report.verified) : "Not yet"}</Fact>
          <Fact label="Published">{report.published ? signed(report.published) : "Not yet"}</Fact>
        </Facts>
      </div>

      <section className="mt-10 max-w-2xl">
        <h2 className="text-lg font-semibold">Summary</h2>
        <p className="mt-2 text-sm whitespace-pre-line break-words">{report.summary}</p>
        <h2 className="mt-6 text-lg font-semibold">Findings</h2>
        <p className="mt-2 text-sm whitespace-pre-line break-words">
          {report.findings ?? <span className="text-muted-foreground">No findings were recorded.</span>}
        </p>
      </section>

      <section className="mt-10 max-w-2xl">
        <h2 className="text-lg font-semibold">Evidence</h2>
        <ResetOnHide>
          <EvidenceList files={report.evidence} editable={status === "draft"} />
          {status === "draft" && <EvidenceUpload report={report.id} />}
        </ResetOnHide>
        {status === "verified" && <p className="mt-3 text-sm text-muted-foreground">Evidence is fixed once a report is verified. Return it to draft to change it.</p>}
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Recommendations</h2>
        {status !== "published"
          ? <p className="mt-3 text-sm text-muted-foreground">Recommendations can be added once this report is published.</p>
          : (
            <>
              {recommendations.length > 0 && (
                <RecommendationList
                  items={recommendations}
                  steps={({ id, status }, textId) => <ResetOnHide><RecommendationSteps id={id} status={status} describedBy={textId} /></ResetOnHide>}
                />
              )}
              <ResetOnHide>
                <NewRecommendation id={randomUUID()} transaction={transaction.id} report={report.id} readers={`${investor.name} and ${investee.name}`} />
              </ResetOnHide>
            </>
          )}
      </section>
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
  published: ({ investor, investee }) => `Shared with ${investor.name} and ${investee.name}. A published report can't be changed. To correct it, publish a new one.`,
};

/** What publishing will do, in figures, before it is confirmed. */
function Consequences({ report, transaction }: { report: Report; transaction: Transaction }) {
  const { unit, verifiedVolume, investor, investee } = transaction;
  const after = report.reportedVolume;
  const alert = after !== null && alertEffect(transaction.procurement, procurement(transaction.expectedVolume, after, transaction.thresholdPct));
  const files = report.evidence.length;
  return (
    <>
      <p>
        {after === null ? "This report has no measurement, so the verified volume stays as it is."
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
