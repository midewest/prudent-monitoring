"use client";

import { useActionState, useId, useState } from "react";
import { controlProps, FormField } from "@/components/form-field";
import { TextLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saleEstimate } from "@/lib/calculations";
import { formatEstimate, formatPercent, todayInLagos } from "@/lib/format";
import { updatePrices } from "@/lib/transactions/actions";
import { pricesAsTyped, readPrices, type PricesField, type SeenPrices } from "@/lib/transactions/new-transaction";

/** What each unit should earn at the prices typed so far, to see before saving. */
function result(form: HTMLFormElement, unit: string) {
  const { prices } = readPrices(new FormData(form));
  if (!prices) return null;
  const { profit, marginPct } = saleEstimate({ volume: 1, price: Number(prices.selling), purchase: Number(prices.purchase), otherCosts: Number(prices.costs) });
  return `At these prices, each ${unit} makes ${profit < 0 ? "a loss" : "a profit"} of ${formatEstimate(Math.abs(profit))}, a margin of ${formatPercent(Math.round((marginPct ?? 0) * 10) / 10)} on sales.`;
}

/** Records the prices a deal was planned on. Sends the ones it was opened with, so it can't overwrite newer ones. */
export function PricesForm({ transaction, unit, seen }: { transaction: string; unit: string; seen: SeenPrices }) {
  const [state, action, pending] = useActionState(updatePrices, null);
  const opened = state?.seen ?? seen;
  const [effect, setEffect] = useState<string | null>(null);
  const values = state?.values ?? pricesAsTyped(opened);
  const errors = state?.errors ?? {};
  const prefix = useId();
  const control = (name: PricesField) => ({ name, defaultValue: values[name], required: true, autoComplete: "off", ...controlProps(`${prefix}-${name}`, errors[name]) } as const);

  return (
    <form key={JSON.stringify(opened)} action={action} onChange={(event) => setEffect(result(event.currentTarget, unit))} className="flex flex-col gap-6">
      <input type="hidden" name="id" value={transaction} />
      <input type="hidden" name="seen" value={JSON.stringify(opened)} />
      <div className="grid gap-6 sm:grid-cols-2">
        <FormField id={`${prefix}-purchase`} label={`Agreed purchase price (₦ per ${unit})`} error={errors.purchase} hint="What the business pays for the goods.">
          <Input {...control("purchase")} inputMode="decimal" />
        </FormField>
        <FormField id={`${prefix}-selling`} label={`Projected selling price (₦ per ${unit})`} error={errors.selling} hint="What it expects to sell them for.">
          <Input {...control("selling")} inputMode="decimal" />
        </FormField>
        <FormField id={`${prefix}-costs`} label={`Other costs (₦ per ${unit})`} error={errors.costs} hint="Transport, storage and the like. Enter 0 if there are none.">
          <Input {...control("costs")} inputMode="decimal" />
        </FormField>
        <FormField id={`${prefix}-priced`} label="Prices agreed on" error={errors.priced} hint="Market movements are measured from this month.">
          <Input {...control("priced")} type="date" max={todayInLagos()} />
        </FormField>
      </div>
      <FormField id={`${prefix}-alert`} label="Price alert threshold (%)" error={errors.alert}
        hint="An alert is raised when the reference price, in naira, has fallen by more than this since the month above.">
        <Input {...control("alert")} inputMode="decimal" className="sm:max-w-48" />
      </FormField>
      <p role="status" className="rounded-xl bg-accent p-4 text-sm text-accent-foreground empty:hidden">{!state?.outdated && effect}</p>
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {state?.message ?? (Object.keys(errors).length > 0 ? "Nothing was saved. Fix the fields marked above." : null)}
      </p>
      <div className="flex items-center gap-5 border-t pt-6">
        {!state?.outdated && <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save prices"}</Button>}
        <TextLink href={`/prudent/transactions/${transaction}`} className="text-sm">{state?.outdated ? "Open the transaction" : "Cancel"}</TextLink>
      </div>
    </form>
  );
}
