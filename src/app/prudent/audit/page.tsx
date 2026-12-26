import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AuditTimeline } from "@/app/prudent/audit-timeline";
import { PageHeader } from "@/components/page-header";
import { PageLoading } from "@/components/page-loading";
import { Panel } from "@/components/panel";
import { Button } from "@/components/ui/button";
import { listAudit } from "@/lib/audit/data";
import { requireRole } from "@/lib/auth/access";
import { getTransaction } from "@/lib/transactions/data";

export const metadata: Metadata = { title: "Audit trail" };

type Props = PageProps<"/prudent/audit">;

export default function AuditPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Audit searchParams={searchParams} />
    </Suspense>
  );
}

/** The whole audit log, or with ?transaction=, everything done on one transaction. */
async function Audit({ searchParams }: Pick<Props, "searchParams">) {
  await requireRole("prudent");
  const { transaction: id, page: asked } = await searchParams;
  const transaction = typeof id === "string" ? await getTransaction(id) : null;
  const page = typeof asked === "string" && /^[1-9]\d{0,5}$/.test(asked) ? Number(asked) : 1;
  if (id !== undefined && !transaction) notFound();
  const { entries, total, pages } = await listAudit({ transactionId: transaction?.id, page });
  if (page > 1 && entries.length === 0) notFound();

  const to = (target: number) => `/prudent/audit?${new URLSearchParams({ ...(transaction && { transaction: transaction.id }), page: String(target) })}`;
  return (
    <>
      <PageHeader
        back={transaction ? { href: `/prudent/transactions/${transaction.id}`, label: transaction.investee.name } : undefined}
        title={transaction ? "Transaction history" : "Audit trail"}
      >
        {transaction ? `Everything recorded on the ${transaction.commodity} transaction financed by ${transaction.investor.name}` : "Everything recorded in the system"}
        , newest first. Entries are made by the database and can&apos;t be changed or deleted. Only Prudent can see them. Times are in Lagos.
      </PageHeader>
      <Panel className="mt-7" title={<>{total === 1 ? "1 entry" : `${total.toLocaleString("en-NG")} entries`}{pages > 1 && `, page ${page} of ${pages}`}</>}>
        <AuditTimeline entries={entries} showTransaction={!transaction} />
        {pages > 1 && (
          <nav aria-label="Pages" className="mt-6 flex justify-between border-t pt-5">
            {page > 1 ? <Button asChild variant="outline"><Link href={to(page - 1)}>Newer entries</Link></Button> : <span />}
            {page < pages && <Button asChild variant="outline"><Link href={to(page + 1)}>Older entries</Link></Button>}
          </nav>
        )}
      </Panel>
    </>
  );
}
