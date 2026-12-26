"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { createClient } from "@/lib/supabase/server";
import { readReport, type Values } from "./report-input";

export type ReportFormState = {
  /** Kept across attempts, so sending the form again can never create a second report. */
  id: string;
  values: Values;
  errors: Partial<Values>;
  /** For an edit: the version these values were written against, which may no longer be the latest. */
  version?: string;
  message?: string;
  /** Someone else changed the report, so nothing typed here can be saved over it. */
  outdated?: boolean;
} | null;
/** The outcome of a step that has no fields: null when it worked. */
export type StepState = { message: string } | null;

const UNIQUE_VIOLATION = "23505";
/** Raised by verify_report and publish_report when the report is not the version that was reviewed. */
const CHANGED_SINCE_REVIEW = "PT409";
const EVIDENCE_MISSING = "PT422";
const RULE_REFUSED = "P0001";

const guid = z.guid();
/** Exactly as the database wrote it. Reading it as a Date would drop the microseconds. */
const version = z.iso.datetime({ offset: true });

export async function createReport(_previous: ReportFormState, form: FormData): Promise<ReportFormState> {
  await requireRole("prudent");

  const sent = guid.safeParse(form.get("id"));
  const id = sent.success ? sent.data : randomUUID();
  const { values, report, errors } = readReport(form);
  if (!report) return { id, values, errors };
  const notSaved = {
    id, values, errors: {},
    message: "We couldn't confirm that this was saved. Please try again: it won't be created twice.",
  };
  const transaction = guid.safeParse(form.get("transaction"));
  if (!transaction.success) return notSaved;

  // Every report starts as a draft. The status, author and audit entry are set by the database.
  const row = { transaction_id: transaction.data, summary: report.summary, findings: report.findings, reported_volume: report.volume };
  const supabase = await createClient();
  let savedAs = id;
  let { error } = await supabase.from("monitoring_reports").insert({ id, ...row });
  if (error?.code === UNIQUE_VIOLATION) {
    const { data: existing, error: readError } = await supabase
      .from("monitoring_reports").select("transaction_id, summary, findings, reported_volume").eq("id", id)
      .maybeSingle<Record<string, unknown>>();
    if (readError) return notSaved;
    const same = existing && Object.entries(row).every(([column, value]) =>
      typeof existing[column] === "number" ? value !== null && existing[column] === Number(value) : existing[column] === value);
    error = null;
    if (!same) {
      // Not a repeat: the browser kept an old form open and it now describes something new.
      savedAs = randomUUID();
      ({ error } = await supabase.from("monitoring_reports").insert({ id: savedAs, ...row }));
    }
  }
  if (error) return notSaved;

  refresh();
  redirect(`/prudent/reports/${savedAs}`);
}

export async function updateReport(_previous: ReportFormState, form: FormData): Promise<ReportFormState> {
  await requireRole("prudent");

  const { values, report, errors } = readReport(form);
  const id = guid.safeParse(form.get("id"));
  const seen = version.safeParse(form.get("version"));
  const state = { id: id.data ?? "", version: seen.data, values, errors: {} };
  if (!report) return { ...state, errors };
  if (!id.success || !seen.success) return { ...state, message: "We couldn't save this. Reload the page and try again." };

  const supabase = await createClient();
  // Only the draft that was opened: this matches nothing if it has changed or is no longer a draft.
  const { data, error } = await supabase
    .from("monitoring_reports")
    .update({ summary: report.summary, findings: report.findings, reported_volume: report.volume })
    .eq("id", id.data).eq("status", "draft").eq("updated_at", seen.data)
    .select("id");
  if (error) return { ...state, message: "We couldn't save your changes. Please try again." };
  if (data.length === 0) {
    return {
      ...state, outdated: true,
      message: "Nothing was saved, because this report changed after you opened it. Copy anything you want to keep, then open the latest version.",
    };
  }

  refresh();
  redirect(`/prudent/reports/${id.data}`);
}

export async function verifyReport(_previous: StepState, form: FormData): Promise<StepState> {
  await requireRole("prudent");
  return signOff("verify_report", form);
}

export async function publishReport(_previous: StepState, form: FormData): Promise<StepState> {
  await requireRole("prudent");
  return signOff("publish_report", form);
}

/** The database does the whole step in one transaction, and only for the version that was on screen. */
async function signOff(step: "verify_report" | "publish_report", form: FormData): Promise<StepState> {
  const id = guid.safeParse(form.get("id"));
  const seen = version.safeParse(form.get("version"));
  if (!id.success || !seen.success) return { message: "We couldn't do that. Reload the page and try again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc(step, { p_report_id: id.data, p_seen_updated_at: seen.data });
  return outcome(error);
}

export async function reopenReport(_previous: StepState, form: FormData): Promise<StepState> {
  await requireRole("prudent");
  const id = guid.safeParse(form.get("id"));
  if (!id.success) return { message: "We couldn't do that. Reload the page and try again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("reopen_report", { p_report_id: id.data });
  return outcome(error);
}

function outcome(error: { code: string } | null): StepState {
  if (!error || error.code === CHANGED_SINCE_REVIEW || error.code === RULE_REFUSED) refresh(); // Show how it stands now.
  if (!error) return null;
  if (error.code === CHANGED_SINCE_REVIEW) {
    return { message: "Nothing was signed off, because this report changed after you opened it. This is the latest version: check it again first." };
  }
  if (error.code === EVIDENCE_MISSING) {
    return { message: "Nothing was verified, because one of the evidence files is missing. Open each one to find it, then remove it and upload it again." };
  }
  if (error.code === RULE_REFUSED) return { message: "That step isn't available, because this report has moved on. This is how it stands now." };
  return { message: "We couldn't confirm that this went through. Reload the page to see how the report stands." };
}
