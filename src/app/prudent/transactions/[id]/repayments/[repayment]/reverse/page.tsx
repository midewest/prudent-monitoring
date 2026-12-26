import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Fact } from "@/components/facts";
import { PageLoading } from "@/components/page-loading";
import { ResetOnHide } from "@/components/reset-on-hide";
import { TextLink } from "@/components/text-link";
import { requireRole } from "@/lib/auth/access";
import { outstandingExposure } from "@/lib/calculations";
import { formatDate, formatNaira } from "@/lib/format";
import { getTransaction } from "@/lib/transactions/data";
import { ReversalForm } from "./reversal-form";

export const metadata: Metadata = { title: "Reverse a repayment" };

type Props = PageProps<"/prudent/transactions/[id]/repayments/[repayment]/reverse">;

export default function ReverseRepaymentPage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <ReverseRepayment params={params} />
    </Suspense>
  );
}

async function ReverseRepayment({ params }: Pick<Props, "params">) {
  await requireRole("prudent");
  const { id, repayment: entryId } = await params;
  const transaction = await getTransaction(id);
  const entry = transaction?.repayments.find((repayment) => repayment.id === entryId);
  if (!transaction || !entry || entry.reverses) notFound();
  const { investee, investor, commodity, outstanding } = transaction;
  return (
    <div className="max-w-xl">
      <TextLink href={`/prudent/transactions/${id}`} className="text-sm">{investee.name}</TextLink>
      <h1 className="mt-3 text-2xl font-semibold">Reverse a repayment</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        For a repayment recorded by mistake on the {commodity} transaction financed by {investor.name}. The original stays on the
        record, and a second entry takes the amount back out. To correct an amount, reverse it and then record the right one.
      </p>
      <dl className="mt-6 border-t text-sm tabular-nums">
        <Fact label={`Repayment recorded ${formatDate(entry.recordedAt)}`}><strong className="font-semibold">{formatNaira(entry.amount)}</strong></Fact>
        <Fact label="Outstanding now">{formatNaira(outstanding)}</Fact>
        {!entry.reversed && (
          <Fact label="Outstanding after the reversal">
            <strong className="font-semibold">{formatNaira(outstandingExposure(outstanding, [{ amount: -entry.amount }]))}</strong>
          </Fact>
        )}
      </dl>
      {entry.reversed
        ? <p className="mt-6 text-sm">This repayment has already been reversed. It can&apos;t be reversed again.</p>
        : <ResetOnHide><ReversalForm transaction={id} repayment={entry.id} id={randomUUID()} readers={`${investor.name} and ${investee.name}`} /></ResetOnHide>}
    </div>
  );
}
