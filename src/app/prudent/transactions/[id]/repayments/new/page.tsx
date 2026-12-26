import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormPage } from "@/components/form-page";
import { PageLoading } from "@/components/page-loading";
import { ResetOnHide } from "@/components/reset-on-hide";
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
    <FormPage
      back={{ href: `/prudent/transactions/${id}`, label: investee.name }} title="Record a repayment"
      note={`Principal repaid by ${investee.name} on the ${commodity} transaction financed by ${investor.name}.`}
    >
      {outstanding > 0
        ? <ResetOnHide><RepaymentForm transaction={id} investee={investee.name} id={randomUUID()} outstanding={String(outstanding)} /></ResetOnHide>
        : <p className="text-sm">This transaction is fully repaid, so there is nothing left to record.</p>}
    </FormPage>
  );
}
