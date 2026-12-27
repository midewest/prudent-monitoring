import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ReportForm } from "@/app/prudent/reports/report-form";
import { FormPage } from "@/components/form-page";
import { PageLoading } from "@/components/page-loading";
import { ResetOnHide } from "@/components/reset-on-hide";
import { requireRole } from "@/lib/auth/access";
import { getReport } from "@/lib/reports/data";
import { getTransaction } from "@/lib/transactions/data";

export const metadata: Metadata = { title: "Edit draft report" };

type Props = PageProps<"/prudent/reports/[id]/edit">;

export default function EditReportPage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <EditReport params={params} />
    </Suspense>
  );
}

async function EditReport({ params }: Pick<Props, "params">) {
  await requireRole("prudent");
  const report = await getReport((await params).id);
  if (!report) notFound();
  if (report.status !== "draft") redirect(`/prudent/reports/${report.id}`);
  const transaction = await getTransaction(report.transactionId);
  if (!transaction) notFound();
  const amends = report.amendsId && await getReport(report.amendsId);
  return (
    <FormPage back={{ href: `/prudent/reports/${report.id}`, label: "Monitoring report" }} title={amends ? "Edit draft amendment" : "Edit draft report"} note={`${transaction.investee.name}, ${transaction.commodity}`}>
      <ResetOnHide>
        <ReportForm
          id={report.id} version={report.version} unit={transaction.unit}
          amends={amends ? { id: amends.id, measured: amends.reportedVolume !== null } : undefined}
          initial={{ summary: report.summary ?? "", findings: report.findings ?? "", volume: report.reportedVolume?.toString() ?? "", reason: report.amendmentReason ?? "" }}
        />
      </ResetOnHide>
    </FormPage>
  );
}
