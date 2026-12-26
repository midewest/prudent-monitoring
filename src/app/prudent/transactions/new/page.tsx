import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { Suspense } from "react";
import { PageLoading } from "@/components/page-loading";
import { requireRole } from "@/lib/auth/access";
import { listParties } from "@/lib/transactions/data";
import { TransactionForm } from "./transaction-form";

export const metadata: Metadata = { title: "New transaction" };

export default function NewTransactionPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <NewTransaction />
    </Suspense>
  );
}

async function NewTransaction() {
  await requireRole("prudent");
  const parties = await listParties();
  return (
    <div className="max-w-xl">
      <h1 className="text-2xl font-semibold">New transaction</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        The investor and investee you choose will each see this transaction in their own account.
      </p>
      <TransactionForm id={randomUUID()} {...parties} />
    </div>
  );
}
