"use client";

import { useActionState, useId, useState } from "react";
import { controlProps, FormField } from "@/components/form-field";
import { TextLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { alertEffect } from "@/lib/alerts/effect";
import { procurement } from "@/lib/calculations";
import { formatVolume } from "@/lib/format";
import { updateTerms } from "@/lib/transactions/actions";
import { readTerms, type SeenTerms } from "@/lib/transactions/new-transaction";

/** Changes the expected volume and alert threshold. Sends the figures it was opened with, so it can't overwrite newer ones. */
export function TermsForm({ transaction, unit, seen }: { transaction: string; unit: string; seen: SeenTerms }) {
  const [state, action, pending] = useActionState(updateTerms, null);
  const opened = state?.seen ?? seen;
  const initial = { expected: opened.expected_volume?.toString() ?? "", threshold: String(opened.deviation_threshold_pct) };
  const [effect, setEffect] = useState<string | null>(null);
  const values = state?.values ?? initial;
  const errors = state?.errors ?? {};
  const prefix = useId();
  const control = (name: "expected" | "threshold") => ({
    name, defaultValue: values[name], inputMode: "decimal", autoComplete: "off", className: "sm:max-w-48", ...controlProps(`${prefix}-${name}`, errors[name]),
  } as const);

  function preview(form: HTMLFormElement) {
    const { terms } = readTerms(new FormData(form));
    const now = procurement(opened.expected_volume, opened.actual_volume, opened.deviation_threshold_pct);
    setEffect(terms && alertEffect(now, procurement(terms.expected === null ? null : Number(terms.expected), opened.actual_volume, Number(terms.threshold))));
  }

  return (
    <form key={JSON.stringify(opened)} action={action} onChange={(event) => preview(event.currentTarget)} className="flex flex-col gap-6">
      <input type="hidden" name="id" value={transaction} />
      <input type="hidden" name="seen" value={JSON.stringify(opened)} />
      <FormField id={`${prefix}-expected`} label={`Expected volume (${unit})`} error={errors.expected}
        hint={opened.actual_volume === null ? "Nothing has been verified yet." : `Verified so far: ${formatVolume(opened.actual_volume, unit)}.`}>
        <Input {...control("expected")} />
      </FormField>
      <FormField id={`${prefix}-threshold`} label="Alert threshold (%)" error={errors.threshold}
        hint="An alert is raised when verified procurement falls short of the expected volume by more than this.">
        <Input {...control("threshold")} required />
      </FormField>
      <p role="status" className="rounded-xl bg-accent p-4 text-sm text-accent-foreground empty:hidden">{!state?.outdated && effect}</p>
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {state?.message ?? (Object.keys(errors).length > 0 ? "Nothing was saved. Fix the fields marked above." : null)}
      </p>
      <div className="flex items-center gap-5 border-t pt-6">
        {!state?.outdated && <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save terms"}</Button>}
        <TextLink href={`/prudent/transactions/${transaction}`} className="text-sm">{state?.outdated ? "Open the transaction" : "Cancel"}</TextLink>
      </div>
    </form>
  );
}
