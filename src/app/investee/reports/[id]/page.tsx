import type { Metadata } from "next";
import { Suspense } from "react";
import { PageLoading } from "@/components/page-loading";
import { PartyReport } from "@/components/party/report";
import { requireRole } from "@/lib/auth/access";

export const metadata: Metadata = { title: "Monitoring report" };

export default function InvesteeReportPage({ params }: PageProps<"/investee/reports/[id]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Details params={params} />
    </Suspense>
  );
}

async function Details({ params }: Pick<PageProps<"/investee/reports/[id]">, "params">) {
  await requireRole("investee");
  return <PartyReport role="investee" id={(await params).id} />;
}
