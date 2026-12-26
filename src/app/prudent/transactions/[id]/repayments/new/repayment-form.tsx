"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useId, useState } from "react";
import { Fact } from "@/components/facts";
import { controlProps, FormField } from "@/components/form-field";
import { TextLink } from "@/components/text-link";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { outstandingExposure } from "@/lib/calculations";
import { formatNaira } from "@/lib/format";
import { recordRepayment, type RepaymentState } from "@/lib/repayments/actions";
import { readRepayment } from "@/lib/repayments/repayment-input";

/** Sends the repayment. If the answer is lost on the way back, it may still have been recorded. */
async function send(previous: RepaymentState, form: FormData): Promise<RepaymentState> {
  try {
    return await recordRepayment(previous, form);
  } catch (error) {
    unstable_rethrow(error);
    // Keeps the same id and balance, so that trying again is recognised as the same repayment.
    return {
      id: String(form.get("id")), outstanding: String(form.get("outstanding")), amount: String(form.get("amount")),
      message: "We couldn't confirm that this was recorded. Please try again: it won't be recorded twice.",
    };
  }
}

export function RepaymentForm({ transaction, investee, id, outstanding }: { transaction: string; investee: string; id: string; outstanding: string }) {
  const [state, action, pending] = useActionState(send, null);
  // The page can refresh while an answer is on screen. After an attempt, stay with what it was sent
  // with: a new id and a new balance would let the same repayment through a second time.
  const opened = state ?? { id, outstanding };
  const balance = Number(opened.outstanding);
  const [typed, setTyped] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [problem, setProblem] = useState<string>();
  const input = useId();
  const error = problem ?? state?.error;

  function review() {
    const { amount, error } = readRepayment(typed, balance);
    setProblem(error);
    if (amount) setConfirming(amount);
  }

  return (
    <>
      <form className="flex flex-col gap-6" onSubmit={(event) => { event.preventDefault(); review(); }}>
        <FormField id={input} label="Amount received (₦)" error={error}
          hint={state?.closed ? undefined : `Up to ${formatNaira(balance)}, the outstanding principal.`}>
          <Input
            {...controlProps(input, error)} value={typed} required inputMode="decimal" autoComplete="off" className="sm:max-w-64"
            disabled={state?.closed} onChange={(event) => { setTyped(event.target.value); setProblem(undefined); }}
          />
        </FormField>
        <p role="alert" className="text-sm text-destructive empty:hidden">{state?.message}</p>
        <div className="flex items-center gap-5 border-t pt-6">
          {!state?.closed && <Button type="submit" disabled={pending}>{pending ? "Recording…" : "Review repayment"}</Button>}
          <TextLink href={`/prudent/transactions/${transaction}`} className="text-sm">{state?.closed ? "Open the transaction" : "Cancel"}</TextLink>
        </div>
      </form>

      <AlertDialog open={confirming !== null} onOpenChange={(open) => { if (!open) setConfirming(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Record this repayment?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="w-full">
                <p>A recorded repayment can&apos;t be changed or deleted. A mistake is corrected by reversing it, and both entries stay on the record.</p>
                <dl className="mt-4 rounded-xl bg-muted px-4 text-foreground tabular-nums">
                  <Fact label={`Repaid by ${investee}`}><strong className="font-semibold">{formatNaira(Number(confirming))}</strong></Fact>
                  <Fact label="Outstanding now">{formatNaira(balance)}</Fact>
                  <Fact label="Outstanding afterwards">
                    <strong className="font-semibold">{formatNaira(outstandingExposure(balance, [{ amount: Number(confirming) }]))}</strong>
                  </Fact>
                </dl>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <form action={(form) => { action(form); setConfirming(null); }}>
            <input type="hidden" name="transaction" value={transaction} />
            <input type="hidden" name="id" value={opened.id} />
            <input type="hidden" name="outstanding" value={opened.outstanding} />
            <input type="hidden" name="amount" value={confirming ?? ""} />
            <AlertDialogFooter>
              <AlertDialogCancel type="button" disabled={pending}>Cancel</AlertDialogCancel>
              <Button type="submit" disabled={pending}>{pending ? "Recording…" : "Record repayment"}</Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
