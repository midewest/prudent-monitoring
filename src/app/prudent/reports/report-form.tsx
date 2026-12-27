"use client";

import { useActionState, useId } from "react";
import { controlProps, FormField } from "@/components/form-field";
import { TextLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createReport, updateReport } from "@/lib/reports/actions";
import type { Field, Values } from "@/lib/reports/report-input";

type Props = {
  id: string; unit: string;
  /** Set for an amendment: the published report it corrects. */
  amends?: { id: string; measured: boolean };
} & ({ transaction: string; version?: never; initial?: Values } | { transaction?: never; version: string; initial: Values });

/** Starts a draft, or edits one. An edit carries the version it was opened at, so it can't overwrite a newer one. */
export function ReportForm({ id, unit, transaction, version, initial, amends }: Props) {
  const [state, action, pending] = useActionState(version ? updateReport : createReport, null);
  const values: Partial<Values> = state?.values ?? initial ?? {};
  // The page can refresh with a newer version while an answer is on screen, for example when the
  // session is renewed. What was typed still belongs to the version it was typed against.
  const opened = state?.version ?? version;
  const errors = state?.errors ?? {};
  const prefix = useId();
  const control = (name: Field) => ({ name, defaultValue: values[name], ...controlProps(`${prefix}-${name}`, errors[name]) });
  const field = (name: Field) => ({ id: `${prefix}-${name}`, error: errors[name] });

  return (
    <form key={opened} action={action} className="flex flex-col gap-6">
      <input type="hidden" name="id" value={state?.id || id} />
      {version
        ? <input type="hidden" name="version" value={opened} />
        : <><input type="hidden" name="transaction" value={transaction} />{amends && <input type="hidden" name="amends" value={amends.id} />}</>}
      {amends && (
        <FormField {...field("reason")} label="Reason for the amendment" hint="What was wrong with the published report. The investor and investee will both read this.">
          <Textarea {...control("reason")} required maxLength={500} rows={2} />
        </FormField>
      )}
      <FormField {...field("summary")} label="Summary" hint="One or two sentences on what was checked and found.">
        <Input {...control("summary")} required maxLength={500} autoComplete="off" />
      </FormField>
      <FormField {...field("volume")} label={amends?.measured ? `Reported volume (${unit})` : `Reported volume (${unit}, optional)`}
        hint={`The quantity found on site. It stays unverified until this report is published. ${amends?.measured ? "The published report stated one, so this one must too." : "Leave it blank if nothing was measured."}`}>
        <Input {...control("volume")} required={amends?.measured} inputMode="decimal" autoComplete="off" className="sm:max-w-48" />
      </FormField>
      <FormField {...field("findings")} label="Findings (optional)" hint="How it was checked, and anything the investor should know.">
        <Textarea {...control("findings")} maxLength={5000} rows={6} />
      </FormField>
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {state?.message ?? (Object.keys(errors).length > 0 ? "Nothing was saved. Fix the fields marked above." : null)}
      </p>
      <div className="flex items-center gap-5 border-t pt-6">
        {!state?.outdated && (
          <Button type="submit" disabled={pending}>{pending ? "Saving…" : version ? "Save changes" : "Save draft"}</Button>
        )}
        <TextLink href={version ? `/prudent/reports/${id}` : amends ? `/prudent/reports/${amends.id}` : `/prudent/transactions/${transaction}`} className="text-sm">
          {state?.outdated ? "Open the latest version" : "Cancel"}
        </TextLink>
      </div>
    </form>
  );
}
