import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AuditTimeline } from "@/app/prudent/audit-timeline";
import { PageLoading } from "@/components/page-loading";
import { TextLink } from "@/components/text-link";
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
      {transaction && <TextLink href={`/prudent/transactions/${transaction.id}`} className="text-sm">{transaction.investee.name}</TextLink>}
      <h1 className={`text-2xl font-semibold ${transaction ? "mt-3" : ""}`}>{transaction ? "Transaction history" : "Audit trail"}</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
        {transaction ? `Everything recorded on the ${transaction.commodity} transaction financed by ${transaction.investor.name}` : "Everything recorded in the system"}
        , newest first. Entries are made by the database and can&apos;t be changed or deleted. Only Prudent can see them. Times are in Lagos.
      </p>
      <p className="mt-6 text-sm">{total === 1 ? "1 entry" : `${total.toLocaleString("en-NG")} entries`}{pages > 1 && `, page ${page} of ${pages}`}</p>
      <AuditTimeline entries={entries} showTransaction={!transaction} />
      {pages > 1 && (
        <nav aria-label="Pages" className="mt-6 flex justify-between text-sm">
          {page > 1 ? <TextLink href={to(page - 1)}>Newer entries</TextLink> : <span />}
          {page < pages && <TextLink href={to(page + 1)}>Older entries</TextLink>}
        </nav>
      )}
    </>
  );
}
