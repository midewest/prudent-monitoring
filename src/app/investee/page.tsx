import type { Metadata } from "next";
import { Suspense } from "react";
import { PageLoading } from "@/components/page-loading";
import { PartyOverview } from "@/components/party/overview";
import { requireRole } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Your transactions" };

export default function InvesteePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  await requireRole("investee");
  return <PartyOverview role="investee" />;
}
