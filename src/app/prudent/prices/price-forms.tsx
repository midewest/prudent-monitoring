"use client";

import { unstable_rethrow } from "next/navigation";
import { useActionState, useId } from "react";
import { controlProps, FormField, SELECT } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { reviewPrice, updatePrices, withdrawPrice, type ReviewState, type UpdateState } from "@/lib/prices/actions";

/** Asks the server to fetch from each source. The browser sends nothing but the request. */
export function UpdateButton() {
  const [state, action, pending] = useActionState<UpdateState>(async () => {
    try {
      return await updatePrices();
    } catch (error) {
      unstable_rethrow(error);
      return { tone: "problem", message: "We couldn't confirm that update. Reload the page to see what was saved. It's safe to try again." };
    }
  }, null);
  return (
    <form action={action} className="flex max-w-xs flex-col items-start gap-2 lg:items-end lg:text-right">
      <Button type="submit" disabled={pending}>{pending ? "Asking the sources…" : "Update market data"}</Button>
      <p role="status" className={`text-sm empty:hidden ${state?.tone === "problem" ? "text-destructive" : ""}`}>{pending ? "This can take up to half a minute." : state?.message}</p>
    </form>
  );
}

const useDecision = (decide: typeof reviewPrice) => useActionState(async (previous: ReviewState, form: FormData): Promise<ReviewState> => {
  try {
    return await decide(previous, form);
  } catch (error) {
    unstable_rethrow(error);
    return { id: String(form.get("id")), reason: String(form.get("reason")), message: "We couldn't confirm that decision. Reload the page to see how this stands." };
  }
}, null);

function Reason({ state }: { state: ReviewState }) {
  const input = useId();
  return (
    <>
      <div className="w-full">
        <FormField id={input} label="Reason" error={state?.error} hint="Kept in the audit trail. Only Prudent sees it.">
          <Textarea {...controlProps(input, state?.error)} name="reason" defaultValue={state?.reason} required maxLength={500} rows={2} />
        </FormField>
      </div>
      <p role="alert" className="text-sm text-destructive empty:hidden">{state?.message}</p>
    </>
  );
}

/** Accept or reject a held or flagged figure. `from` is the decision on screen, so a colleague's isn't overwritten unseen. */
export function ReviewForm({ id, from, describedBy }: { id: string; from: "accepted" | "rejected" | null; describedBy: string }) {
  const [state, action, pending] = useDecision(reviewPrice);
  const choices = [["accepted", "Accept"], ["rejected", "Reject"]].filter(([decision]) => decision !== from);
  return (
    <form action={action} className="mt-3 flex max-w-xl flex-col items-start gap-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="from" value={from ?? ""} />
      <Reason state={state} />
      <div className="flex gap-3">
        {choices.map(([decision, label]) => (
          <Button key={decision} type="submit" name="decision" value={decision} variant="outline" size="sm" disabled={pending} aria-describedby={describedBy}>{label}</Button>
        ))}
      </div>
    </form>
  );
}

/** Take any unflagged figure off display. A flagged one is accepted or rejected instead. */
export function WithdrawForm({ groups }: { groups: { name: string; figures: { id: string; label: string }[] }[] }) {
  const [state, action, pending] = useDecision(withdrawPrice);
  const input = useId();
  return (
    <form action={action} className="mt-3 flex max-w-xl flex-col items-start gap-3">
      <input type="hidden" name="to" value="withdrawn" />
      <div className="w-full">
        <FormField id={input} label="Figure" hint="Per tonne. A flagged figure is accepted or rejected instead.">
          <select key={state?.id} {...controlProps(input)} name="id" defaultValue={state?.id ?? ""} required className={SELECT}>
            <option value="">Choose one</option>
            {groups.filter(({ figures }) => figures.length > 0).map(({ name, figures }) => (
              <optgroup key={name} label={name}>{figures.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}</optgroup>
            ))}
          </select>
        </FormField>
      </div>
      <Reason state={state} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>Withdraw</Button>
      <p role="status" className="text-sm empty:hidden">{state?.done}</p>
    </form>
  );
}

/** Undo a withdrawal, with a reason of its own. */
export function ReinstateForm({ id, describedBy }: { id: string; describedBy: string }) {
  const [state, action, pending] = useDecision(withdrawPrice);
  return (
    <form action={action} className="mt-3 flex max-w-xl flex-col items-start gap-3">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="to" value="reinstated" />
      <Reason state={state} />
      <Button type="submit" variant="outline" size="sm" disabled={pending} aria-describedby={describedBy}>Reinstate</Button>
    </form>
  );
}
