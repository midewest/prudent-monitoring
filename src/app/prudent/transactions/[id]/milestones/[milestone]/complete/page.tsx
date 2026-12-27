import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormPage } from "@/components/form-page";
import { PageLoading } from "@/components/page-loading";
import { Quiet } from "@/components/panel";
import { ResetOnHide } from "@/components/reset-on-hide";
import { TextLink } from "@/components/text-link";
import { requireRole } from "@/lib/auth/access";
import { formatDate, todayInLagos } from "@/lib/format";
import { listMilestones } from "@/lib/milestones/data";
import { listReports } from "@/lib/reports/data";
import { getTransaction } from "@/lib/transactions/data";
import { CompletionForm } from "./completion-form";

export const metadata: Metadata = { title: "Complete a milestone" };

type Props = PageProps<"/prudent/transactions/[id]/milestones/[milestone]/complete">;

export default function CompleteMilestonePage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <CompleteMilestone params={params} />
    </Suspense>
  );
}

async function CompleteMilestone({ params }: Pick<Props, "params">) {
  await requireRole("prudent");
  const { id, milestone: milestoneId } = await params;
  const transaction = await getTransaction(id);
  if (!transaction) notFound();
  const [milestones, reports] = await Promise.all([listMilestones([transaction]), listReports(id)]);
  const milestone = milestones.find((m) => m.id === milestoneId);
  // One with a target completes itself, so there is no page for it.
  if (!milestone || milestone.pct !== null) notFound();
  const published = reports.filter((report) => report.status === "published");
  return (
    <FormPage
      back={{ href: `/prudent/transactions/${id}`, label: transaction.investee.name }} title="Complete a milestone"
      note={`“${milestone.title}”, due ${formatDate(milestone.dueDate)}. ${transaction.investor.name} and ${transaction.investee.name} will see that it was met, and the report that confirms it.`}
    >
      {milestone.status !== "pending"
        ? <p className="text-sm">This milestone has already been {milestone.status}. <TextLink href={`/prudent/transactions/${id}`}>Open the transaction</TextLink></p>
        : published.length === 0
          ? (
            <>
              <Quiet>A milestone is completed by a published report, and this transaction has none yet.</Quiet>
              <TextLink href={`/prudent/transactions/${id}/reports/new`} className="mt-4 inline-block text-sm">Write a report</TextLink>
            </>
          )
          : (
            <ResetOnHide>
              <CompletionForm
                transaction={id} milestone={milestone.id} today={todayInLagos()}
                reports={published.map((report) => ({ id: report.id, name: `${report.summary || "No summary"}${report.publishedAt ? `, published ${formatDate(report.publishedAt)}` : ""}` }))}
              />
            </ResetOnHide>
          )}
    </FormPage>
  );
}
