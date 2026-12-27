import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { PageLoading } from "@/components/page-loading";
import { Panel, Quiet } from "@/components/panel";
import { TransactionTable } from "@/components/portfolio-tables";
import { Position } from "@/components/position";
import { InvesteeFacts } from "@/components/transaction-facts";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/access";
import { portfolioTotals } from "@/lib/calculations";
import { getInvestee } from "@/lib/investees/data";
import { listTransactions } from "@/lib/transactions/data";

export const metadata: Metadata = { title: "Investee" };

type Props = PageProps<"/prudent/investees/[id]">;

export default function InvesteePage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Profile params={params} />
    </Suspense>
  );
}

async function Profile({ params }: Pick<Props, "params">) {
  await requireRole("prudent");
  const investee = await getInvestee((await params).id);
  if (!investee) notFound();
  const transactions = (await listTransactions()).filter((t) => t.investee.id === investee.id);
  return (
    <>
      <PageHeader
        back={{ href: "/prudent/investees", label: "Investees" }} title={investee.name}
        actions={<Button asChild variant="outline"><Link href={`/prudent/investees/${investee.id}/edit`}>Edit profile</Link></Button>}
      >
        {investee.sector ?? undefined}
      </PageHeader>
      <div className="mt-7 grid gap-6 lg:grid-cols-2">
        <Position {...portfolioTotals(transactions)} />
        <InvesteeFacts investee={investee} title="Profile" />
      </div>
      {transactions.length === 0
        ? (
          <Panel title="Transactions" className="mt-6">
            <Quiet>This business has no transactions yet.</Quiet>
            <Button asChild variant="outline" className="mt-4"><Link href="/prudent/transactions/new">New transaction</Link></Button>
          </Panel>
        )
        : <TransactionTable transactions={transactions} viewer="prudent" />}
    </>
  );
}
