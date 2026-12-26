import type { Metadata } from "next";
import { Suspense } from "react";
import { PageLoading } from "@/components/page-loading";
import { PartyTransaction } from "@/components/party/transaction";
import { requireRole } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Transaction" };

export default function InvesteeTransactionPage({ params }: PageProps<"/investee/transactions/[id]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Details params={params} />
    </Suspense>
  );
}

async function Details({ params }: Pick<PageProps<"/investee/transactions/[id]">, "params">) {
  await requireRole("investee");
  return <PartyTransaction role="investee" id={(await params).id} />;
}
