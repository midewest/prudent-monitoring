"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { moveMilestone } from "@/lib/milestones/actions";

/**
 * What Prudent can do with a milestone. One that a target decides can only be withdrawn, and only while it isn't met.
 * `describedBy` is the element holding its title.
 */
export function MilestoneSteps({ id, transaction, status, target, met, describedBy }: {
  id: string; transaction: string; status: "pending" | "completed" | "withdrawn"; target: boolean; met: boolean; describedBy: string;
}) {
  const [state, move, pending] = useActionState(moveMilestone, null);
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="ml-auto empty:hidden max-sm:ml-0">
      {status === "completed" && (
        <form action={move}>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="to" value="pending" />
          <Button type="submit" variant="outline" size="sm" disabled={pending} aria-describedby={describedBy}>Reopen</Button>
        </form>
      )}
      {status === "pending" && !met && (
        <div className="flex flex-wrap gap-3">
          {!target && <Button asChild variant="outline" size="sm"><Link href={`/prudent/transactions/${transaction}/milestones/${id}/complete`} aria-describedby={describedBy}>Mark as completed</Link></Button>}
          <AlertDialog open={confirming} onOpenChange={setConfirming}>
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="sm" disabled={pending} aria-describedby={describedBy}>Withdraw</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Withdraw this milestone?</AlertDialogTitle>
                <AlertDialogDescription>It stays on the record, marked as withdrawn, and the investor and investee will see that. This can&apos;t be undone.</AlertDialogDescription>
              </AlertDialogHeader>
              <form action={(form) => { move(form); setConfirming(false); }}>
                <input type="hidden" name="id" value={id} /><input type="hidden" name="to" value="withdrawn" />
                <AlertDialogFooter>
                  <AlertDialogCancel type="button" disabled={pending}>Cancel</AlertDialogCancel>
                  <Button type="submit" disabled={pending}>Withdraw</Button>
                </AlertDialogFooter>
              </form>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
      <p role="alert" className="mt-2 text-sm text-destructive empty:hidden">{state?.message}</p>
    </div>
  );
}
