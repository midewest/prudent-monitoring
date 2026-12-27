import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ReportForm } from "@/app/prudent/reports/report-form";
import { FormPage } from "@/components/form-page";
import { PageLoading } from "@/components/page-loading";
import { requireRole } from "@/lib/auth/access";
import { formatDate } from "@/lib/format";
import { amendmentsOf } from "@/lib/reports/amendments";
import { getReport, listReports } from "@/lib/reports/data";
import { getTransaction, type Transaction } from "@/lib/transactions/data";

export const metadata: Metadata = { title: "New monitoring report" };

type Props = PageProps<"/prudent/transactions/[id]/reports/new">;

export default function NewReportPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <NewReport params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function NewReport({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  await requireRole("prudent");
  const transaction = await getTransaction((await params).id);
  if (!transaction) notFound();
  const { amends } = await searchParams;
  if (amends !== undefined) return <NewAmendment transaction={transaction} amends={String(amends)} />;
  return (
    <FormPage
      back={{ href: `/prudent/transactions/${transaction.id}`, label: transaction.investee.name }} title="New monitoring report"
      note="It starts as a draft that only Prudent can see. You can add evidence after saving it."
    >
      <ReportForm id={randomUUID()} unit={transaction.unit} transaction={transaction.id} />
    </FormPage>
  );
}

/** A new report that corrects a published one. It starts from what that one said, so only what was wrong has to change. */
async function NewAmendment({ transaction, amends }: { transaction: Transaction; amends: string }) {
  await requireRole("prudent");
  const [report, reports] = await Promise.all([getReport(amends), listReports(transaction.id)]);
  if (report?.status !== "published" || report.transactionId !== transaction.id) notFound();
  const { correctedBy } = amendmentsOf(report, reports);
  if (correctedBy) redirect(`/prudent/reports/${correctedBy.id}`);
  return (
    <FormPage
      back={{ href: `/prudent/reports/${report.id}`, label: "Monitoring report" }} title="Amend a published report"
      note={`The report published on ${formatDate(report.published ? report.published.at : "")} stays as it is, and each will link to the other. This starts as a draft that only Prudent can see. Evidence isn't copied, so add the files that support the correction after saving.`}
    >
      <ReportForm
        id={randomUUID()} unit={transaction.unit} transaction={transaction.id} amends={{ id: report.id, measured: report.reportedVolume !== null }}
        initial={{ summary: report.summary ?? "", findings: report.findings ?? "", volume: report.reportedVolume?.toString() ?? "", reason: "" }}
      />
    </FormPage>
  );
}
