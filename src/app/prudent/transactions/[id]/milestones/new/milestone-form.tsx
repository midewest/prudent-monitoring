"use client";

import { useActionState, useId, useState } from "react";
import { controlProps, FormField, SELECT } from "@/components/form-field";
import { TextLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatNaira, formatPeriod, formatVolume } from "@/lib/format";
import { addMilestone } from "@/lib/milestones/actions";
import type { Measure, MilestoneField } from "@/lib/milestones/input";

const HOW: Record<Measure, string> = {
  report: "A published report confirms it", volume: "Verified procurement reaches a volume", repaid: "Total repaid reaches an amount",
};

export function MilestoneForm({ transaction, id, unit, repaid, verified, capital, startsOn, endsOn }: {
  transaction: string; id: string; unit: string; repaid: number; verified: number | null; capital: number; startsOn: string | null; endsOn: string | null;
}) {
  const [state, action, pending] = useActionState(addMilestone, null);
  const [measure, setMeasure] = useState<Measure>("report");
  const values = state?.values;
  const errors = state?.errors ?? {};
  const prefix = useId();
  const props = (name: MilestoneField) => ({ name, defaultValue: values?.[name], ...controlProps(`${prefix}-${name}`, errors[name]) });
  const number = { required: true, inputMode: "decimal", autoComplete: "off", className: "sm:max-w-64" } as const;

  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="id" value={state?.id ?? id} />
      <input type="hidden" name="transaction" value={transaction} />
      <FormField id={`${prefix}-title`} label="Milestone" error={errors.title} hint="What should have happened, such as “Warehouse secured”.">
        <Input {...props("title")} required maxLength={120} autoComplete="off" />
      </FormField>
      <FormField id={`${prefix}-measure`} label="It is met when" error={errors.measure}
        hint={measure === "report" ? "You mark it as completed, and name the report." : "This is worked out from the records. Nobody marks it by hand."}>
        {/* React resets a form after each attempt but not a select's choice, so the key re-creates it. */}
        <select key={values?.measure} {...props("measure")} onChange={(event) => setMeasure(event.target.value as Measure)} className={SELECT}>
          {Object.entries(HOW).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </FormField>
      {measure === "volume" && (
        <FormField id={`${prefix}-volume`} label={`Verified volume (${unit})`} error={errors.volume}
          hint={verified === null ? "Nothing has been verified yet." : `Verified so far: ${formatVolume(verified, unit)}.`}>
          <Input {...props("volume")} {...number} />
        </FormField>
      )}
      {measure === "repaid" && (
        <FormField id={`${prefix}-repaid`} label="Total repaid (₦)" error={errors.repaid}
          hint={`Counts every repayment, not only the next one. Repaid so far: ${formatNaira(repaid)} of ${formatNaira(capital)}.`}>
          <Input {...props("repaid")} {...number} />
        </FormField>
      )}
      <FormField id={`${prefix}-due`} label="Due" error={errors.due} hint={startsOn && endsOn ? `The transaction runs from ${formatPeriod(startsOn, endsOn)}.` : undefined}>
        <Input {...props("due")} type="date" required className="sm:max-w-64" />
      </FormField>
      <p className="rounded-xl bg-muted p-4 text-sm">A milestone can&apos;t be reworded or given a new date once it is added. If it stops applying, withdraw it and add another.</p>
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {state?.message ?? (Object.keys(errors).length > 0 ? "Nothing was saved. Fix the fields marked above." : null)}
      </p>
      <div className="flex items-center gap-5 border-t pt-6">
        <Button type="submit" disabled={pending}>{pending ? "Adding…" : "Add milestone"}</Button>
        <TextLink href={`/prudent/transactions/${transaction}`} className="text-sm">Cancel</TextLink>
      </div>
    </form>
  );
}
