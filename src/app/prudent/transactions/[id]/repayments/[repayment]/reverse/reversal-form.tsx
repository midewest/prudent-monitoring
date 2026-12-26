"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useId } from "react";
import { controlProps, FormField } from "@/components/form-field";
import { TextLink } from "@/components/text-link";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { reverseRepayment, type ReversalState } from "@/lib/repayments/actions";

/** Sends the reversal. If the answer is lost on the way back, it may still have been recorded. */
async function send(previous: ReversalState, form: FormData): Promise<ReversalState> {
  try {
    return await reverseRepayment(previous, form);
  } catch (error) {
    unstable_rethrow(error);
    // Keeps the same id, so that trying again is recognised as the same reversal.
    return {
      id: String(form.get("id")), reason: String(form.get("reason")),
      message: "We couldn't confirm that this was reversed. Please try again: it won't be reversed twice.",
    };
  }
}

export function ReversalForm({ transaction, repayment, id, readers }: { transaction: string; repayment: string; id: string; readers: string }) {
  const [state, action, pending] = useActionState(send, null);
  const input = useId();
  return (
    <form action={action} className="mt-7 flex flex-col gap-6">
      <input type="hidden" name="id" value={state?.id ?? id} />
      <input type="hidden" name="transaction" value={transaction} />
      <input type="hidden" name="repayment" value={repayment} />
      <FormField id={input} label="Reason" error={state?.error} hint={state?.closed ? undefined : `${readers} will see this. A reversal can't be changed or undone.`}>
        <Textarea {...controlProps(input, state?.error)} name="reason" defaultValue={state?.reason} required maxLength={500} rows={3} disabled={state?.closed} />
      </FormField>
      <p role="alert" className="text-sm text-destructive empty:hidden">{state?.message}</p>
      <div className="flex items-center gap-5 border-t pt-6">
        {!state?.closed && <Button type="submit" variant="destructive" disabled={pending}>{pending ? "Reversing…" : "Reverse repayment"}</Button>}
        <TextLink href={`/prudent/transactions/${transaction}`} className="text-sm">{state?.closed ? "Open the transaction" : "Cancel"}</TextLink>
      </div>
    </form>
  );
}
