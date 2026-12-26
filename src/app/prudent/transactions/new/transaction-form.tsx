"use client";

import { useActionState, useId, useState, type ReactNode } from "react";
import { controlProps, FormField, SELECT } from "@/components/form-field";
import { TextLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseDecimal } from "@/lib/decimal";
import { formatNaira } from "@/lib/format";
import { createTransaction } from "@/lib/transactions/actions";
import type { Field, Values } from "@/lib/transactions/new-transaction";

type Party = { id: string; name: string };

export function TransactionForm({ id, investors, investees }: { id: string; investors: Party[]; investees: Party[] }) {
  const [state, action, pending] = useActionState(createTransaction, null);
  const [capital, setCapital] = useState("");
  const amount = parseDecimal(capital, 2);
  const values: Partial<Values> = state?.values ?? { unit: "MT", threshold: "10" };
  const errors = state?.errors ?? {};
  const prefix = useId();

  const props = (name: Field) => ({ name, defaultValue: values[name], ...controlProps(`${prefix}-${name}`, errors[name]) });
  const field = (name: Field, label: string, input: ReactNode, hint?: ReactNode) => (
    <FormField id={`${prefix}-${name}`} label={label} hint={hint} error={errors[name]}>{input}</FormField>
  );
  // React resets a form after each attempt but not a select's choice, so the key re-creates it.
  const choice = (name: "investee" | "investor", options: Party[]) => (
    <select key={values[name]} {...props(name)} required className={SELECT}>
      <option value="">Choose one</option>
      {options.map((party) => <option key={party.id} value={party.id}>{party.name}</option>)}
    </select>
  );

  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="id" value={state?.id ?? id} />
      <div className="grid gap-6 sm:grid-cols-2">
        {field("investee", "Investee", choice("investee", investees), "The business receiving the capital.")}
        {field("investor", "Investor", choice("investor", investors), "Whose capital is being deployed.")}
      </div>
      {field("commodity", "Commodity", <Input {...props("commodity")} required maxLength={60} autoComplete="off" />)}
      {field("capital", "Capital deployed (₦)",
        <Input {...props("capital")} required inputMode="decimal" autoComplete="off" onChange={(e) => setCapital(e.target.value)} />,
        amount !== null && Number(amount) > 0 ? formatNaira(Number(amount)) : "In naira.")}
      <div className="grid gap-6 sm:grid-cols-2">
        {field("expected", "Expected volume (optional)", <Input {...props("expected")} inputMode="decimal" autoComplete="off" />,
          "Without this, shortfalls can't be monitored.")}
        {field("unit", "Unit", <Input {...props("unit")} required maxLength={12} autoComplete="off" />)}
      </div>
      {field("threshold", "Alert threshold (%)", <Input {...props("threshold")} required inputMode="decimal" autoComplete="off" />,
        "An alert is raised when verified procurement falls short of the expected volume by more than this.")}
      <p className="rounded-xl bg-muted p-4 text-sm">
        Check these details first. The investee, investor, commodity, amount and unit can&apos;t be changed after you create the transaction.
      </p>
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {state?.message ?? (Object.keys(errors).length > 0 ? "Nothing was saved. Fix the fields marked above." : null)}
      </p>
      <div className="flex items-center gap-5 border-t pt-6">
        <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create transaction"}</Button>
        <TextLink href="/prudent" className="text-sm">Cancel</TextLink>
      </div>
    </form>
  );
}
