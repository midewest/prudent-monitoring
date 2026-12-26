import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ReportForm } from "@/app/prudent/reports/report-form";
import { PageLoading } from "@/components/page-loading";
import { ResetOnHide } from "@/components/reset-on-hide";
import { TextLink } from "@/components/text-link";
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
  return (
    <div className="max-w-xl">
      <TextLink href={`/prudent/reports/${report.id}`} className="text-sm">Monitoring report</TextLink>
      <h1 className="mt-3 text-2xl font-semibold">Edit draft report</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {transaction.investee.name}, {transaction.commodity}
      </p>
      <ResetOnHide>
        <ReportForm
          id={report.id} version={report.version} unit={transaction.unit}
          initial={{ summary: report.summary ?? "", findings: report.findings ?? "", volume: report.reportedVolume?.toString() ?? "" }}
        />
      </ResetOnHide>
    </div>
  );
}
