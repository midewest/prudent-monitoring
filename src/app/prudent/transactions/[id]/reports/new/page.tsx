import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ReportForm } from "@/app/prudent/reports/report-form";
import { PageLoading } from "@/components/page-loading";
import { TextLink } from "@/components/text-link";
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
    <div className="max-w-xl">
      <TextLink href={`/prudent/transactions/${transaction.id}`} className="text-sm">{transaction.investee.name}</TextLink>
      <h1 className="mt-3 text-2xl font-semibold">New monitoring report</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        It starts as a draft that only Prudent can see. You can add evidence after saving it.
      </p>
      <ReportForm id={randomUUID()} unit={transaction.unit} transaction={transaction.id} />
    </div>
  );
}
