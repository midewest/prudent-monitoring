"use server";

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { readSeen } from "@/lib/form-values";
import { insertOnce } from "@/lib/supabase/insert-once";
import { createClient } from "@/lib/supabase/server";
import { readInvestee, seenInvestee, type InvesteeValues, type SeenInvestee } from "./input";

export type InvesteeState = {
  /** Kept across attempts, so sending the form again can never add a second business. */
  id: string;
  values: InvesteeValues;
  errors: Partial<InvesteeValues>;
  seen?: SeenInvestee;
  message?: string;
  outdated?: boolean;
} | null;

type Client = Awaited<ReturnType<typeof createClient>>;

/** Whether another investee already has this name. Two alike would be easy to mix up when assigning a transaction. */
async function nameTaken(supabase: Client, name: string, except: string) {
  const { data, error } = await supabase.from("organizations").select("id, name").eq("type", "investee");
  return !error && data.some((other) => other.id !== except && other.name.toLowerCase() === name.toLowerCase());
}

export async function createInvestee(_previous: InvesteeState, form: FormData): Promise<InvesteeState> {
  await requireRole("prudent");

  const sent = z.guid().safeParse(form.get("id"));
  const id = sent.success ? sent.data : randomUUID();
  const { values, investee, errors } = readInvestee(form);
  if (!investee) return { id, values, errors };

  const supabase = await createClient();
  if (await nameTaken(supabase, investee.name, id)) return { id, values, errors: { name: "There is already an investee with this name." } };
  const saved = await insertOnce(supabase, "organizations", id, { type: "investee", ...investee });
  if (saved.error) return { id, values, errors: {}, message: "We couldn't confirm that this was saved. Please try again: it won't be added twice." };

  refresh();
  redirect(`/prudent/investees/${saved.id}`);
}

export async function updateInvestee(_previous: InvesteeState, form: FormData): Promise<InvesteeState> {
  await requireRole("prudent");

  const { values, investee, errors } = readInvestee(form);
  const id = z.guid().safeParse(form.get("id"));
  const seen = readSeen(form, seenInvestee);
  const state = { id: id.data ?? "", values, seen, errors: {} };
  if (!investee) return { ...state, errors };
  if (!id.success || !seen) return { ...state, message: "We couldn't save this. Reload the page and try again." };

  const supabase = await createClient();
  if (await nameTaken(supabase, investee.name, id.data)) return { ...state, errors: { name: "There is already an investee with this name." } };
  // Only over the profile that was on screen: this matches nothing if a colleague has changed it since.
  let change = supabase.from("organizations").update(investee).eq("id", id.data).eq("type", "investee");
  for (const [column, value] of Object.entries(seen)) change = value === null ? change.is(column, null) : change.eq(column, value);
  const { data, error } = await change.select("id");
  if (error) return { ...state, message: "We couldn't save your changes. Please try again." };
  if (data.length === 0) return { ...state, outdated: true, message: "Nothing was saved, because this profile changed after you opened it. Open it again to see how it stands." };

  refresh();
  redirect(`/prudent/investees/${id.data}`);
}
