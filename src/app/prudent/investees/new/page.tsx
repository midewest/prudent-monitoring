import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { Suspense } from "react";
import { FormPage } from "@/components/form-page";
import { PageLoading } from "@/components/page-loading";
import { requireRole } from "@/lib/auth/access";
import { InvesteeForm } from "../investee-form";

export const metadata: Metadata = { title: "New investee" };

export default function NewInvesteePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <NewInvestee />
    </Suspense>
  );
}

async function NewInvestee() {
  await requireRole("prudent");
  return (
    <FormPage back={{ href: "/prudent/investees", label: "Investees" }} title="New investee" note="Once it is added, you can create a transaction for it. Its investors will be able to read this profile.">
      <InvesteeForm id={randomUUID()} />
    </FormPage>
  );
}
