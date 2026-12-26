import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormPage } from "@/components/form-page";
import { PageLoading } from "@/components/page-loading";
import { ResetOnHide } from "@/components/reset-on-hide";
import { requireRole } from "@/lib/auth/access";
import { getTransaction } from "@/lib/transactions/data";
import { TermsForm } from "./terms-form";

export const metadata: Metadata = { title: "Monitoring terms" };

type Props = PageProps<"/prudent/transactions/[id]/terms">;

export default function TermsPage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Terms params={params} />
    </Suspense>
  );
}

async function Terms({ params }: Pick<Props, "params">) {
  await requireRole("prudent");
  const transaction = await getTransaction((await params).id);
  if (!transaction) notFound();
  const { id, investee, investor, commodity, unit, expectedVolume, verifiedVolume, thresholdPct } = transaction;
  return (
    <FormPage
      back={{ href: `/prudent/transactions/${id}`, label: investee.name }} title="Monitoring terms"
      note={`What verified procurement of ${commodity} is measured against. Saving rechecks it straight away, and ${investor.name} sees any alert that results.`}
    >
      <ResetOnHide>
        <TermsForm transaction={id} unit={unit} seen={{ expected_volume: expectedVolume, deviation_threshold_pct: thresholdPct, actual_volume: verifiedVolume }} />
      </ResetOnHide>
    </FormPage>
  );
}
