"use client";

import { useActionState, useId, type ReactNode } from "react";
import { controlProps, FormField } from "@/components/form-field";
import { TextLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createInvestee, updateInvestee } from "@/lib/investees/actions";
import type { InvesteeField, SeenInvestee } from "@/lib/investees/input";

/** Adds an investee, or edits the one in `seen`. Sends the profile it was opened with, so it can't overwrite a newer one. */
export function InvesteeForm({ id, seen }: { id: string; seen?: SeenInvestee }) {
  const [state, action, pending] = useActionState(seen ? updateInvestee : createInvestee, null);
  const opened = state?.seen ?? seen;
  const errors = state?.errors ?? {};
  const prefix = useId();
  const field = (name: InvesteeField, label: string, { hint, ...input }: { hint?: ReactNode; required?: boolean; maxLength?: number; type?: string } = {}) => (
    <FormField id={`${prefix}-${name}`} label={label} hint={hint} error={errors[name]}>
      <Input {...controlProps(`${prefix}-${name}`, errors[name])} name={name} defaultValue={state?.values[name] ?? opened?.[name] ?? ""} autoComplete="off" {...input} />
    </FormField>
  );
  return (
    <form action={action} className="flex flex-col gap-6">
      <input type="hidden" name="id" value={seen ? id : state?.id ?? id} />
      {opened && <input type="hidden" name="seen" value={JSON.stringify(opened)} />}
      {field("name", "Business name", { required: true, maxLength: 80 })}
      <div className="grid gap-6 sm:grid-cols-2">
        {field("sector", "Sector", { required: true, maxLength: 80, hint: "Such as Agricultural commodities." })}
        {field("location", "Location", { required: true, maxLength: 80, hint: "Such as Kano, Kano State." })}
      </div>
      {field("registration_number", "Registration number (optional)", { maxLength: 40 })}
      <div className="grid gap-6 sm:grid-cols-2">
        {field("contact_name", "Contact (optional)", { maxLength: 80 })}
        {field("contact_email", "Contact email (optional)", { maxLength: 120, type: "email" })}
      </div>
      {!seen && <p className="rounded-xl bg-muted p-4 text-sm">This adds the business, not a sign-in for it. An administrator sets up its account separately.</p>}
      <p role="alert" className="text-sm text-destructive empty:hidden">
        {state?.message ?? (Object.keys(errors).length > 0 ? "Nothing was saved. Fix the fields marked above." : null)}
      </p>
      <div className="flex items-center gap-5 border-t pt-6">
        {!state?.outdated && <Button type="submit" disabled={pending}>{pending ? "Saving…" : seen ? "Save profile" : "Add investee"}</Button>}
        <TextLink href={seen ? `/prudent/investees/${id}` : "/prudent/investees"} className="text-sm">{state?.outdated ? "Open the profile" : "Cancel"}</TextLink>
      </div>
    </form>
  );
}
