"use client";

import { useActionState, useId, type ReactNode } from "react";
import { Fact } from "@/components/facts";
import { controlProps, FormField, SELECT } from "@/components/form-field";
import { TextLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatNaira } from "@/lib/format";
import { updateDetails } from "@/lib/transactions/actions";
import { detailsAsTyped, type DetailsField, type SeenDetails } from "@/lib/transactions/new-transaction";

type Party = { id: string; name: string };

/** Corrects a transaction. Once something rests on them, the parties, goods and capital are shown but can't be edited. */
export function DetailsForm({ transaction, seen, fixed, investors, investees }: { transaction: string; seen: SeenDetails; fixed: boolean; investors: Party[]; investees: Party[] }) {
  const [state, action, pending] = useActionState(updateDetails, null);
  const opened = state?.seen ?? seen;
  const values = state?.values ?? detailsAsTyped(opened);
  const errors = state?.errors ?? {};
  const prefix = useId();
  const props = (name: DetailsField) => ({ name, defaultValue: values[name], ...controlProps(`${prefix}-${name}`, errors[name]) });
  const field = (name: DetailsField, label: string, input: ReactNode, hint?: ReactNode) => (
    <FormField id={`${prefix}-${name}`} label={label} hint={hint} error={errors[name]}>{input}</FormField>
  );
  const choice = (name: "investee" | "investor", options: Party[]) => (
    <select key={values[name]} {...props(name)} required className={SELECT}>
      {options.map((party) => <option key={party.id} value={party.id}>{party.name}</option>)}
    </select>
  );
  const nameOf = (id: string, options: Party[]) => options.find((party) => party.id === id)?.name;

  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="id" value={transaction} />
      <input type="hidden" name="seen" value={JSON.stringify(opened)} />
      {fixed ? (
        <div>
          <dl className="rounded-xl bg-muted px-4 text-sm tabular-nums">
            <Fact label="Investee">{nameOf(opened.investee, investees)}</Fact>
            <Fact label="Investor">{nameOf(opened.investor, investors)}</Fact>
            <Fact label="Commodity">{opened.commodity}, in {opened.unit}</Fact>
            <Fact label="Capital deployed">{formatNaira(opened.capital)}</Fact>
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">These are fixed, because a report has been published or a repayment recorded.</p>
        </div>
      ) : (
        <>
          <div className="grid gap-6 sm:grid-cols-2">
            {field("investee", "Investee", choice("investee", investees))}
            {field("investor", "Investor", choice("investor", investors), "Changing this moves access to the new investor.")}
          </div>
          <div className="grid gap-6 sm:grid-cols-2">
            {field("commodity", "Commodity", <Input {...props("commodity")} required maxLength={60} autoComplete="off" />)}
            {field("unit", "Unit", <Input {...props("unit")} required maxLength={12} autoComplete="off" />)}
          </div>
          {field("capital", "Capital deployed (₦)", <Input {...props("capital")} required inputMode="decimal" autoComplete="off" />, `Now ${formatNaira(opened.capital)}.`)}
        </>
      )}
      {field("activity", "Commercial activity", <Textarea {...props("activity")} required maxLength={300} rows={3} />, "What the business will do with the capital.")}
      <div className="grid gap-6 sm:grid-cols-2">
        {field("starts", "Starts", <Input {...props("starts")} type="date" required />)}
        {field("ends", "Ends", <Input {...props("ends")} type="date" required />)}
      </div>
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {state?.message ?? (Object.keys(errors).length > 0 ? "Nothing was saved. Fix the fields marked above." : null)}
      </p>
      <div className="flex items-center gap-5 border-t pt-6">
        {!state?.outdated && <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save details"}</Button>}
        <TextLink href={`/prudent/transactions/${transaction}`} className="text-sm">{state?.outdated ? "Open the transaction" : "Cancel"}</TextLink>
      </div>
    </form>
  );
}
