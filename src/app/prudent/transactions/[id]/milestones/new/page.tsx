import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormPage } from "@/components/form-page";
import { PageLoading } from "@/components/page-loading";
import { requireRole } from "@/lib/auth/access";
import { getTransaction } from "@/lib/transactions/data";
import { MilestoneForm } from "./milestone-form";

export const metadata: Metadata = { title: "New milestone" };

type Props = PageProps<"/prudent/transactions/[id]/milestones/new">;

export default function NewMilestonePage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <NewMilestone params={params} />
    </Suspense>
  );
}

async function NewMilestone({ params }: Pick<Props, "params">) {
  await requireRole("prudent");
  const transaction = await getTransaction((await params).id);
  if (!transaction) notFound();
  const { id, investee, investor, commodity, unit, repaid, verifiedVolume, capitalDeployed, startsOn, endsOn } = transaction;
  return (
    <FormPage
      back={{ href: `/prudent/transactions/${id}`, label: investee.name }} title="New milestone"
      note={`Something agreed for the ${commodity} transaction, and the date it is due. ${investor.name} and ${investee.name} will both see it.`}
    >
      <MilestoneForm transaction={id} id={randomUUID()} unit={unit} repaid={repaid} verified={verifiedVolume} capital={capitalDeployed} startsOn={startsOn} endsOn={endsOn} />
    </FormPage>
  );
}
