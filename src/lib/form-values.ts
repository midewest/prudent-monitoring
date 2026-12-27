import { z } from "zod";
import { parseDecimal } from "@/lib/decimal";

/** Checked values for form fields. Each takes the message to show beside the field when what was typed won't do. */
export const decimal = (places: number, message: string, allowed: (value: number) => boolean) =>
  z.string().transform((typed, context) => {
    const value = parseDecimal(typed, places);
    if (value !== null && allowed(Number(value))) return value;
    context.addIssue({ code: "custom", message });
    return z.NEVER;
  });
export const text = (max: number, message: string) =>
  z.string().transform((typed) => typed.trim().replace(/\s+/g, " ")).pipe(z.string().min(1, message).max(max, message));
/** A calendar day, as a date field sends it: 2027-01-31. */
export const day = (message: string) =>
  z.iso.date({ error: message, abort: true }).refine((date) => date >= "2000-01-01" && date < "2100-01-01", { error: message, abort: true });
export const blank = z.string().regex(/^\s*$/).transform(() => null);

type Read<Key extends string, Checked> = { values: Record<Key, string>; errors: Partial<Record<Key, string>>; checked: Checked | null };

/** What was typed, plus either the checked values or a message for each field that needs fixing. */
export function readForm<Key extends string, Checked>(
  fields: { shape: Record<Key, unknown>; safeParse: (values: unknown) => z.ZodSafeParseResult<Checked> }, form: FormData,
): Read<Key, Checked> {
  const values = Object.fromEntries((Object.keys(fields.shape) as Key[]).map((field) => {
    const typed = form.get(field);
    return [field, typeof typed === "string" ? typed.slice(0, 500) : ""];
  })) as Record<Key, string>;
  const parsed = fields.safeParse(values);
  if (parsed.success) return { values, checked: parsed.data, errors: {} };
  const errors: Partial<Record<Key, string>> = {};
  for (const { path, message } of parsed.error.issues) errors[path[0] as Key] ??= message;
  return { values, checked: null, errors };
}

/** A hidden field holding what was on screen when a form was opened. Undefined if it is missing or has been altered. */
export function readSeen<Seen>(form: FormData, schema: z.ZodType<Seen>): Seen | undefined {
  const sent = form.get("seen");
  if (typeof sent !== "string") return undefined;
  try { return schema.safeParse(JSON.parse(sent)).data; } catch { return undefined; }
}
