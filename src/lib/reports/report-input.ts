import { z } from "zod";
import { parseDecimal } from "@/lib/decimal";

const prose = (max: number, message: string) =>
  z.string().transform((typed) => typed.replaceAll("\r\n", "\n").trim()).pipe(z.string().max(max, message));

const VOLUME = "Enter a volume such as 80 or 1,200.5, or leave this blank if nothing was measured.";
const schema = z.object({
  summary: prose(500, "Keep the summary to 500 characters.").pipe(z.string().min(1, "Enter a short summary.")),
  findings: prose(5000, "Keep the findings to 5,000 characters.").transform((text) => text || null),
  /** Zero is a real measurement: nothing was procured. Blank means nothing was measured. */
  volume: z.string().transform((typed, context) => {
    if (typed.trim() === "") return null;
    const value = parseDecimal(typed, 3);
    if (value !== null) return value;
    context.addIssue({ code: "custom", message: VOLUME });
    return z.NEVER;
  }),
  /** Why a published report is being corrected. Only an amendment has one. */
  reason: prose(500, "Keep the reason to 500 characters.").transform((text) => text || null),
});

export type ReportInput = z.output<typeof schema>;
export type Field = keyof ReportInput;
export type Values = Record<Field, string>;
const FIELDS = Object.keys(schema.shape) as Field[];

/**
 * What was typed, plus either the checked report or a message for each field that needs fixing. `amends` is the
 * published report this one corrects, if it is an amendment.
 */
export function readReport(form: FormData, amends?: { reportedVolume: number | null } | null) {
  const values = Object.fromEntries(
    FIELDS.map((field) => { const typed = form.get(field); return [field, typeof typed === "string" ? typed.slice(0, 6000) : ""]; }),
  ) as Values;
  const parsed = schema.superRefine(({ reason, volume }, context) => {
    if (!amends) return;
    if (reason === null) context.addIssue({ code: "custom", path: ["reason"], message: "Say what was wrong with the published report." });
    // Left out, it would be unclear whether the old measurement still stands. The database refuses it too.
    if (amends.reportedVolume !== null && volume === null) context.addIssue({ code: "custom", path: ["volume"], message: "Enter the volume, because the report this amends stated one." });
  }).safeParse(values);
  if (parsed.success) return { values, report: parsed.data, errors: null };
  const errors: Partial<Values> = {};
  for (const { path, message } of parsed.error.issues) errors[path[0] as Field] ??= message;
  return { values, report: null, errors };
}
