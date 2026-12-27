import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormPage } from "@/components/form-page";
import { PageLoading } from "@/components/page-loading";
import { ResetOnHide } from "@/components/reset-on-hide";
import { requireRole } from "@/lib/auth/access";
import { listReports } from "@/lib/reports/data";
import { getTransaction, listParties } from "@/lib/transactions/data";
import { DetailsForm } from "./details-form";

export const metadata: Metadata = { title: "Edit transaction details" };

type Props = PageProps<"/prudent/transactions/[id]/details">;

export default function DetailsPage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Details params={params} />
    </Suspense>
  );
}

async function Details({ params }: Pick<Props, "params">) {
  await requireRole("prudent");
  const transaction = await getTransaction((await params).id);
  if (!transaction) notFound();
  const [parties, reports] = await Promise.all([listParties(), listReports(transaction.id)]);
  const { id, investee, investor, commodity, capitalDeployed, unit, activity, startsOn, endsOn } = transaction;
  // The database decides this again when the form is saved.
  const fixed = transaction.repayments.length > 0 || reports.some((report) => report.status === "published");
  return (
    <FormPage
      back={{ href: `/prudent/transactions/${id}`, label: investee.name }} title="Edit transaction details"
      note={`${investor.name} and ${investee.name} both see these details. Every change is kept in the audit trail.`}
    >
      <ResetOnHide>
        <DetailsForm
          transaction={id} fixed={fixed} {...parties}
          seen={{ investee: investee.id, investor: investor.id, commodity, capital: capitalDeployed, unit, activity, starts: startsOn, ends: endsOn }}
        />
      </ResetOnHide>
    </FormPage>
  );
}
