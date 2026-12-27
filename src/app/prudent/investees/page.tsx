import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PlusIcon } from "@/components/icons";
import { PageHeader } from "@/components/page-header";
import { PageLoading } from "@/components/page-loading";
import { Panel, Quiet } from "@/components/panel";
import { Table, Td, Th, Tr } from "@/components/table";
import { TextLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth/access";
import { portfolioTotals } from "@/lib/calculations";
import { formatNaira } from "@/lib/format";
import { listInvestees } from "@/lib/investees/data";
import { listTransactions } from "@/lib/transactions/data";

export const metadata: Metadata = { title: "Investees" };

export default function InvesteesPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Investees />
    </Suspense>
  );
}

async function Investees() {
  await requireRole("prudent");
  const [investees, transactions] = await Promise.all([listInvestees(), listTransactions()]);
  return (
    <>
      <PageHeader title="Investees" actions={<Button asChild><Link href="/prudent/investees/new"><PlusIcon />New investee</Link></Button>}>
        The businesses that receive capital, and what each still owes.
      </PageHeader>
      <Panel title="All investees" flush className="mt-7">
        {investees.length === 0
          ? <Quiet className="px-5 py-5 sm:px-6">There are no investees yet. Add the first one before you create a transaction.</Quiet>
          : (
            <Table label="All investees">
              <thead><Tr><Th>Business</Th><Th>Location</Th><Th>Contact</Th><Th amount>Transactions</Th><Th amount>Outstanding</Th></Tr></thead>
              <tbody>
                {investees.map((investee) => {
                  const theirs = transactions.filter((t) => t.investee.id === investee.id);
                  return (
                    <Tr key={investee.id}>
                      <Td>
                        <TextLink href={`/prudent/investees/${investee.id}`} className="font-medium">{investee.name}</TextLink>
                        <span className="block text-muted-foreground">{investee.sector ?? "No sector recorded"}</span>
                      </Td>
                      <Td label="Location">{investee.location ?? <span className="text-muted-foreground">Not recorded</span>}</Td>
                      <Td label="Contact">{investee.contactName ?? <span className="text-muted-foreground">Not recorded</span>}</Td>
                      <Td amount label="Transactions">{theirs.length}</Td>
                      <Td amount label="Outstanding"><strong className="font-semibold">{formatNaira(portfolioTotals(theirs).outstanding)}</strong></Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          )}
      </Panel>
    </>
  );
}
