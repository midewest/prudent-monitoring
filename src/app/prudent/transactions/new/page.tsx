import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { Suspense } from "react";
import { FormPage } from "@/components/form-page";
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
    <FormPage back={{ href: "/prudent", label: "Portfolio overview" }} title="New transaction" note="The investor and investee you choose will each see this transaction in their own account.">
      <TransactionForm id={randomUUID()} {...parties} />
    </FormPage>
  );
}
