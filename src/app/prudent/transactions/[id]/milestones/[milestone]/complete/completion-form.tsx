"use client";

import { useActionState, useId } from "react";
import { controlProps, FormField, SELECT } from "@/components/form-field";
import { TextLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { completeMilestone } from "@/lib/milestones/actions";

export function CompletionForm({ transaction, milestone, reports, today }: { transaction: string; milestone: string; reports: { id: string; name: string }[]; today: string }) {
  const [state, action, pending] = useActionState(completeMilestone, null);
  const errors = state?.errors ?? {};
  const prefix = useId();
  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="id" value={milestone} />
      <input type="hidden" name="transaction" value={transaction} />
      <FormField id={`${prefix}-report`} label="Report that confirms it" error={errors.report} hint="Only published reports are listed.">
        <select key={state?.values.report} {...controlProps(`${prefix}-report`, errors.report)} name="report" defaultValue={state?.values.report ?? (reports.length === 1 ? reports[0].id : "")} required className={SELECT}>
          <option value="">Choose one</option>
          {reports.map((report) => <option key={report.id} value={report.id}>{report.name}</option>)}
        </select>
      </FormField>
      <FormField id={`${prefix}-completed`} label="Completed on" error={errors.completed} hint="The day it happened, not the day it was reported.">
        <Input {...controlProps(`${prefix}-completed`, errors.completed)} name="completed" type="date" defaultValue={state?.values.completed} max={today} required className="sm:max-w-64" />
      </FormField>
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {state?.message ?? (Object.keys(errors).length > 0 ? "Nothing was saved. Fix the fields marked above." : null)}
      </p>
      <div className="flex items-center gap-5 border-t pt-6">
        {!state?.outdated && <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Mark as completed"}</Button>}
        <TextLink href={`/prudent/transactions/${transaction}`} className="text-sm">{state?.outdated ? "Open the transaction" : "Cancel"}</TextLink>
      </div>
    </form>
  );
}
