"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { publishReport, reopenReport, verifyReport } from "@/lib/reports/actions";

/** The next steps for a report. Each carries the version on screen, and the database refuses any other. */
export function Steps({ id, version, status, publishing, children }: {
  id: string; version: string; status: "draft" | "verified"; publishing: ReactNode; children?: ReactNode;
}) {
  const [verifyState, verify, verifying] = useActionState(verifyReport, null);
  const [publishState, publish, isPublishing] = useActionState(publishReport, null);
  const [reopenState, reopen, reopening] = useActionState(reopenReport, null);
  const [confirming, setConfirming] = useState(false);
  const busy = verifying || isPublishing || reopening;
  const report = <><input type="hidden" name="id" value={id} /><input type="hidden" name="version" value={version} /></>;

  return (
    <div>
      <div className="flex flex-wrap gap-3">
        {status === "draft" ? (
          <form action={verify}>
            {report}
            <Button type="submit" disabled={busy}>{verifying ? "Verifying…" : "Verify report"}</Button>
          </form>
        ) : (
          <>
            <AlertDialog open={confirming} onOpenChange={setConfirming}>
              <AlertDialogTrigger asChild>
                <Button disabled={busy}>Publish report</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Publish this report?</AlertDialogTitle>
                  <AlertDialogDescription asChild><div className="flex flex-col gap-2">{publishing}</div></AlertDialogDescription>
                </AlertDialogHeader>
                {/* Closes once the answer is in, so a changed report has to be looked at again before a retry. */}
                <form action={(form) => { publish(form); setConfirming(false); }}>
                  {report}
                  <AlertDialogFooter>
                    <AlertDialogCancel type="button" disabled={isPublishing}>Cancel</AlertDialogCancel>
                    <Button type="submit" disabled={isPublishing}>{isPublishing ? "Publishing…" : "Publish report"}</Button>
                  </AlertDialogFooter>
                </form>
              </AlertDialogContent>
            </AlertDialog>
            <form action={reopen}>
              {report}
              <Button type="submit" variant="outline" disabled={busy}>{reopening ? "Returning…" : "Return to draft"}</Button>
            </form>
          </>
        )}
        {children}
      </div>
      <p role="alert" className="mt-3 text-sm text-destructive empty:hidden">
        {(verifyState ?? publishState ?? reopenState)?.message}
      </p>
    </div>
  );
}
