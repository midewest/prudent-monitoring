"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { canSavePrices, recordPriceReview, recordPriceUpdate, recordPriceWithdrawal, recordRates } from "@/lib/supabase/price-writer";
import { fetchReferences, REQUEST_URL } from "./eurostat";
import { fetchImf, IMF_URL } from "./imf";
import type { Answer } from "./observation";
import { fetchRates, RATES_PAGE, RATES_SOURCE, type Rates } from "./rates";
import { SOURCES, type SourceKey } from "./references";

export type UpdateState = { tone: "done" | "problem"; message: string } | null;
export type ReviewState = { id?: string; reason: string; error?: string; message?: string; done?: string } | null;

const STALE_SCREEN = "PT409";
/** The kind of error only. Its message can quote a request header, and so the service-role key. */
const logFailure = (what: string, error: unknown) => console.error(`${what}:`, error instanceof Error ? error.name : "unknown error");
const problem = (message: string): UpdateState => ({ tone: "problem", message });
const DENIED = "The database refused this server's access, so nothing was changed. Trying again won't help: the service-role key saved on the server needs correcting.";
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** How one source's part of an update went. Null means the server's own access was refused, which is the same for all of them. */
type Outcome = { ok: boolean; message: string; /** It couldn't be saved or recorded at all. */ lost?: boolean } | null;

/**
 * Asks each source for its figures and saves what is new. It takes nothing from the browser: whoever presses the
 * button chooses when to ask, never what is saved. One source failing doesn't stop the others.
 */
export async function updatePrices(): Promise<UpdateState> {
  const viewer = await requireRole("prudent"); // checked with getUser()
  if (!canSavePrices()) return problem("Updates aren't set up on this server, so nothing was changed.");
  const [rates, eurostat, imf] = await Promise.all([fetchRates(), fetchReferences(), fetchImf()]);
  const outcomes: NonNullable<Outcome>[] = [];
  // Rates first, so a new price can be compared in naira as soon as it lands.
  for (const save of [() => saveRates(viewer.id, rates), () => saveFigures(viewer.id, "eurostat", REQUEST_URL, eurostat), () => saveFigures(viewer.id, "imf", IMF_URL, imf)]) {
    const outcome = await save();
    if (!outcome) return problem(DENIED);
    outcomes.push(outcome);
  }
  refresh();
  if (outcomes.every((outcome) => outcome.lost)) return problem("We couldn't save this update, so nothing was changed. Please try again.");
  const [money, ...figures] = outcomes;
  return { tone: outcomes.every((outcome) => outcome.ok) ? "done" : "problem", message: [...figures, money].map((outcome) => outcome.message).join(" ") };
}

/** Records a source's answer, or that it failed. If the database refuses the answer, the attempt is recorded all the same. */
async function save<Result>(what: string, record: () => Promise<{ result: Result | null; error: { denied: boolean } | null }>, recordRefusal: () => Promise<unknown>, answered: boolean): Promise<{ result: Result } | Outcome> {
  const notSaved = { ok: false, lost: true, message: `We couldn't save this update from ${what}, so none of its figures were changed. Please try again.` };
  try {
    const { result, error } = await record();
    if (error?.denied) return null;
    if (!error && result) return { result };
    if (answered) await recordRefusal();
  } catch (error) {
    logFailure("Price update not recorded", error);
  }
  return notSaved;
}
const REFUSED = { ok: false, failure: "invalid", reason: "The database refused the figures." } as const;

async function saveFigures(actor: string, source: SourceKey, url: string, answer: Answer): Promise<Outcome> {
  const { name, saved: credit } = SOURCES[source];
  const outcome = await save(name === "IMF" ? "the IMF" : name, () => recordPriceUpdate(actor, credit, url, answer), () => recordPriceUpdate(actor, credit, url, REFUSED), answer.ok);
  if (!outcome || !("result" in outcome)) return outcome;
  if (!answer.ok) return { ok: false, message: `${answer.reason} No ${name} figure was changed.` };
  const { saved, problems } = outcome.result;
  const held = saved.filter((s) => s.held).length, unusual = saved.filter((s) => s.unusual).length, off = saved.filter((s) => s.withdrawn).length;
  const parts = [
    saved.length === 0 ? "already up to date." : `${count(saved.length, "figure")} saved.`,
    held > 0 && `${held} held for review.`, unusual > 0 && `${unusual} flagged as an unusual change.`,
    off > 0 && `${off} kept off display, because someone withdrew or rejected the same figure before.`,
    problems.length > 0 && `Some figures couldn't be used: ${[...new Set(problems.map((p) => p.commodity))].join(", ")}. The history below says why.`,
  ];
  return { ok: problems.length === 0, message: `${name}: ${parts.filter(Boolean).join(" ")}` };
}

async function saveRates(actor: string, answer: Rates): Promise<Outcome> {
  const outcome = await save("the European Commission", () => recordRates(actor, RATES_SOURCE, RATES_PAGE, answer), () => recordRates(actor, RATES_SOURCE, RATES_PAGE, REFUSED), answer.ok);
  if (!outcome || !("result" in outcome)) return outcome;
  if (!answer.ok) return { ok: false, message: `${answer.reason} No exchange rate was changed.` };
  const { rates_saved: saved, problems } = outcome.result;
  return {
    ok: problems.length === 0,
    message: `Exchange rates: ${saved === 0 ? "already up to date." : `${count(saved, "monthly rate")} saved.`}${problems.length > 0 ? " Some couldn't be used. The history below says why." : ""}`,
  };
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
