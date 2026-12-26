"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { canSavePrices, recordPriceReview, recordPriceUpdate, recordPriceWithdrawal } from "@/lib/supabase/price-writer";
import { fetchReferences, REQUEST_URL } from "./eurostat";
import { SOURCE } from "./references";

export type UpdateState = { tone: "done" | "problem"; message: string } | null;
export type ReviewState = { id?: string; reason: string; error?: string; message?: string; done?: string } | null;

const STALE_SCREEN = "PT409";
/** The kind of error only. Its message can quote a request header, and so the service-role key. */
const logFailure = (what: string, error: unknown) => console.error(`${what}:`, error instanceof Error ? error.name : "unknown error");
const problem = (message: string): UpdateState => ({ tone: "problem", message });
const NOT_RECORDED = "We couldn't save this update, so nothing was changed. Please try again.";
const DENIED = "The database refused this server's access, so nothing was changed. Trying again won't help: the service-role key saved on the server needs correcting.";

/**
 * Fetches the figures from Eurostat and saves what is new. It takes nothing from the browser: whoever
 * presses the button chooses when to ask, never what is saved.
 */
export async function updatePrices(): Promise<UpdateState> {
  const viewer = await requireRole("prudent"); // checked with getUser()
  if (!canSavePrices()) return problem("Updates aren't set up on this server, so nothing was changed.");
  const answer = await fetchReferences();
  try {
    const { result, error } = await recordPriceUpdate(viewer.id, SOURCE, REQUEST_URL, answer);
    if (error?.denied) return problem(DENIED);
    if (error || !result) {
      // The database refused the figures. Record the attempt all the same.
      if (answer.ok) await recordPriceUpdate(viewer.id, SOURCE, REQUEST_URL, { ok: false, failure: "invalid", reason: "The database refused the figures." });
      refresh();
      return problem(NOT_RECORDED);
    }
    refresh();
    if (!answer.ok) return problem(`${answer.reason} Nothing was changed.`);
    const { saved, problems } = result;
    const held = saved.filter((s) => s.held).length, unusual = saved.filter((s) => s.unusual).length, off = saved.filter((s) => s.withdrawn).length;
    const parts = [
      saved.length === 0 ? "Already up to date with Eurostat." : `${saved.length} ${saved.length === 1 ? "figure" : "figures"} saved.`,
      held > 0 && `${held} held for review.`, unusual > 0 && `${unusual} flagged as an unusual change.`,
      off > 0 && `${off} kept off display, because someone withdrew or rejected the same figure before.`,
      problems.length > 0 && `Some figures couldn't be used: ${[...new Set(problems.map((p) => p.commodity))].join(", ")}. The history below says why.`,
    ];
    return { tone: problems.length ? "problem" : "done", message: parts.filter(Boolean).join(" ") };
  } catch (error) {
    logFailure("Price update not recorded", error);
    return problem(NOT_RECORDED);
  }
}

const review = z.object({ id: z.guid(), from: z.enum(["", "accepted", "rejected"]), decision: z.enum(["accepted", "rejected"]) });

/** A person's decision on a figure that was held or flagged. It sends a decision, never a price. */
export async function reviewPrice(_previous: ReviewState, form: FormData): Promise<ReviewState> {
  const viewer = await requireRole("prudent");
  const sent = review.safeParse({ id: form.get("id"), from: form.get("from"), decision: form.get("decision") });
  return decide(form, sent.success && ((reason) => recordPriceReview(viewer.id, { ...sent.data, from: sent.data.from || null, reason })));
}

const withdrawal = z.object({ id: z.guid(), to: z.enum(["withdrawn", "reinstated"]) });

/** Takes a figure off display, or puts it back. Like a review, it sends a decision, never a price. */
export async function withdrawPrice(_previous: ReviewState, form: FormData): Promise<ReviewState> {
  const viewer = await requireRole("prudent");
  const sent = withdrawal.safeParse({ id: form.get("id"), to: form.get("to") });
  const state = await decide(form, sent.success && ((reason) => recordPriceWithdrawal(viewer.id, { id: sent.data.id, withdraw: sent.data.to === "withdrawn", reason })));
  if (state) return { ...state, id: sent.data?.id };
  return sent.data?.to === "withdrawn" ? { reason: "", done: "Withdrawn. It's now in the list above, and can be reinstated." } : null;
}

/** Saves a person's decision with their reason, or says why it wasn't saved. */
async function decide(form: FormData, save: false | ((reason: string) => ReturnType<typeof recordPriceReview>)): Promise<ReviewState> {
  const typed = form.get("reason");
  const reason = typeof typed === "string" ? typed.replaceAll("\r\n", "\n").trim().slice(0, 1000) : "";
  if (!save) return { reason, message: "We couldn't do that. Reload the page and try again." };
  if (reason.length < 1 || reason.length > 500) return { reason, error: "Enter a reason of up to 500 characters." };
  try {
    const { error } = await save(reason);
    if (error?.code === STALE_SCREEN) {
      refresh();
      return { reason, message: "Nothing was changed, because someone decided on this after you opened it. This is how it stands now." };
    }
    if (error?.denied) return { reason, message: DENIED };
    if (error) return { reason, message: "We couldn't confirm that change. Reload the page to see how this stands." };
  } catch (error) {
    logFailure("Price decision not recorded", error);
    return { reason, message: "We couldn't save this decision, so nothing was changed. Please try again." };
  }
  refresh();
  return null;
}
