"use client";

import { useActionState, useId, useState } from "react";
import { controlProps, FormField } from "@/components/form-field";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { addRecommendation, moveRecommendation } from "@/lib/recommendations/actions";
import { NEXT, type Status } from "@/lib/recommendations/status";

/** Adds a recommendation that follows from one published report. */
export function NewRecommendation({ id, transaction, report, readers }: { id: string; transaction: string; report: string; readers: string }) {
  const [state, action, pending] = useActionState(addRecommendation, null);
  const input = useId();
  return (
    <form key={state?.id ?? id} action={action} className="mt-6 flex max-w-2xl flex-col items-start gap-4">
      <input type="hidden" name="id" value={state?.id ?? id} />
      <input type="hidden" name="transaction" value={transaction} />
      <input type="hidden" name="report" value={report} />
      <div className="w-full">
        <FormField id={input} label="Add a recommendation" error={state?.error}
          hint={`${readers} will see it straight away. It can't be reworded afterwards, only withdrawn.`}>
          <Textarea {...controlProps(input, state?.error)} name="text" defaultValue={state?.text} required maxLength={1000} rows={3} />
        </FormField>
      </div>
      <p role="alert" className="text-sm text-destructive empty:hidden">{state?.message}</p>
      <Button type="submit" variant="outline" disabled={pending}>{pending ? "Adding…" : "Add recommendation"}</Button>
    </form>
  );
}

const STEP: Record<Status, Partial<Record<Status, string>>> = {
  open: { in_progress: "Start" }, in_progress: { done: "Mark as done" }, done: { in_progress: "Reopen" }, withdrawn: {},
};

/** Moves a recommendation on from the status on screen. `describedBy` is the element holding its text. */
export function RecommendationSteps({ id, status, describedBy }: { id: string; status: Status; describedBy: string }) {
  const [state, move, pending] = useActionState(moveRecommendation, null);
  const [confirming, setConfirming] = useState(false);
  const target = (to: Status) => (
    <><input type="hidden" name="id" value={id} /><input type="hidden" name="from" value={status} /><input type="hidden" name="to" value={to} /></>
  );
  return (
    <div className="mt-3 empty:hidden">
      {NEXT[status].length > 0 && (
        <div className="flex flex-wrap gap-3">
          {NEXT[status].map((to) => to === "withdrawn" ? (
            <AlertDialog key={to} open={confirming} onOpenChange={setConfirming}>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" size="sm" disabled={pending} aria-describedby={describedBy}>Withdraw</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Withdraw this recommendation?</AlertDialogTitle>
                  <AlertDialogDescription>It stays on the record, marked as withdrawn. This can&apos;t be undone.</AlertDialogDescription>
                </AlertDialogHeader>
                <form action={(form) => { move(form); setConfirming(false); }}>
                  {target(to)}
                  <AlertDialogFooter>
                    <AlertDialogCancel type="button" disabled={pending}>Cancel</AlertDialogCancel>
                    <Button type="submit" disabled={pending}>Withdraw</Button>
                  </AlertDialogFooter>
                </form>
              </AlertDialogContent>
            </AlertDialog>
          ) : (
            <form key={to} action={move}>
              {target(to)}
              <Button type="submit" variant="outline" size="sm" disabled={pending} aria-describedby={describedBy}>{STEP[status][to]}</Button>
            </form>
          ))}
        </div>
      )}
      <p role="alert" className="mt-2 text-sm text-destructive empty:hidden">{state?.message}</p>
    </div>
  );
}
