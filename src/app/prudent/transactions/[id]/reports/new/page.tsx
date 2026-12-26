import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ReportForm } from "@/app/prudent/reports/report-form";
import { FormPage } from "@/components/form-page";
import { PageLoading } from "@/components/page-loading";
import { requireRole } from "@/lib/auth/access";
import { getTransaction } from "@/lib/transactions/data";

export const metadata: Metadata = { title: "New monitoring report" };

type Props = PageProps<"/prudent/transactions/[id]/reports/new">;

export default function NewReportPage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <NewReport params={params} />
    </Suspense>
  );
}

async function NewReport({ params }: Pick<Props, "params">) {
  await requireRole("prudent");
  const transaction = await getTransaction((await params).id);
  if (!transaction) notFound();
  return (
    <FormPage
      back={{ href: `/prudent/transactions/${transaction.id}`, label: transaction.investee.name }} title="New monitoring report"
      note="It starts as a draft that only Prudent can see. You can add evidence after saving it."
    >
      <ReportForm id={randomUUID()} unit={transaction.unit} transaction={transaction.id} />
    </FormPage>
  );
}
