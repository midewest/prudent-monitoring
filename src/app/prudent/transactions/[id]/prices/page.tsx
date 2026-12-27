import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FormPage } from "@/components/form-page";
import { PageLoading } from "@/components/page-loading";
import { ResetOnHide } from "@/components/reset-on-hide";
import { requireRole } from "@/lib/auth/access";
import { getTransaction } from "@/lib/transactions/data";
import { PricesForm } from "./prices-form";

export const metadata: Metadata = { title: "Agreed prices" };

type Props = PageProps<"/prudent/transactions/[id]/prices">;

export default function AgreedPricesPage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <Prices params={params} />
    </Suspense>
  );
}

async function Prices({ params }: Pick<Props, "params">) {
  await requireRole("prudent");
  const transaction = await getTransaction((await params).id);
  if (!transaction) notFound();
  const { id, investee, investor, commodity, unit, prices, priceAlertPct } = transaction;
  return (
    <FormPage
      back={{ href: `/prudent/transactions/${id}`, label: investee.name }} title="Agreed prices"
      note={`What the ${commodity.toLowerCase()} is bought and sold for. They are used to estimate profit and to watch the market, and ${investor.name} and ${investee.name} both see them.`}
    >
      <ResetOnHide>
        <PricesForm
          transaction={id} unit={unit}
          seen={{ purchase_price: prices?.purchase ?? null, selling_price: prices?.selling ?? null, other_costs: prices?.otherCosts ?? null, priced_on: prices?.pricedOn ?? null, price_alert_pct: priceAlertPct }}
        />
      </ResetOnHide>
    </FormPage>
  );
}
