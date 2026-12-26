import type { Metadata } from "next";
import { Suspense } from "react";
import { PageLoading } from "@/components/page-loading";
import { PartyTransaction } from "@/components/party/transaction";
import { requireRole } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Transaction" };

export default function InvestorTransactionPage({ params }: PageProps<"/investor/transactions/[id]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Details params={params} />
    </Suspense>
  );
}

async function Details({ params }: Pick<PageProps<"/investor/transactions/[id]">, "params">) {
  await requireRole("investor");
  return <PartyTransaction role="investor" id={(await params).id} />;
}
