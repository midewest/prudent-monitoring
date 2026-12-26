import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageLoading } from "@/components/page-loading";
import { ResetOnHide } from "@/components/reset-on-hide";
import { TextLink } from "@/components/text-link";
import { requireRole } from "@/lib/auth/access";
import { getTransaction } from "@/lib/transactions/data";
import { RepaymentForm } from "./repayment-form";

export const metadata: Metadata = { title: "Record a repayment" };

type Props = PageProps<"/prudent/transactions/[id]/repayments/new">;

export default function NewRepaymentPage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <NewRepayment params={params} />
    </Suspense>
  );
}

async function NewRepayment({ params }: Pick<Props, "params">) {
  await requireRole("prudent");
  const transaction = await getTransaction((await params).id);
  if (!transaction) notFound();
  const { id, investee, investor, commodity, outstanding } = transaction;
  return (
    <div className="max-w-xl">
      <TextLink href={`/prudent/transactions/${id}`} className="text-sm">{investee.name}</TextLink>
      <h1 className="mt-3 text-2xl font-semibold">Record a repayment</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Principal repaid by {investee.name} on the {commodity} transaction financed by {investor.name}.
      </p>
      {outstanding > 0
        ? <ResetOnHide><RepaymentForm transaction={id} investee={investee.name} id={randomUUID()} outstanding={String(outstanding)} /></ResetOnHide>
        : <p className="mt-6 text-sm">This transaction is fully repaid, so there is nothing left to record.</p>}
    </div>
  );
}
