import { z } from "zod";
import { parseDecimal } from "@/lib/decimal";

const decimal = (places: number, message: string, allowed: (value: number) => boolean) =>
  z.string().transform((typed, context) => {
    const value = parseDecimal(typed, places);
    if (value !== null && allowed(Number(value))) return value;
    context.addIssue({ code: "custom", message });
    return z.NEVER;
  });
const text = (max: number, message: string) =>
  z.string().transform((typed) => typed.trim().replace(/\s+/g, " ")).pipe(z.string().min(1, message).max(max, message));

const VOLUME = "Enter a volume above zero, such as 1,200.5, or leave this blank.";
const schema = z.object({
  investee: z.guid("Choose the investee."),
  investor: z.guid("Choose the investor."),
  commodity: text(60, "Enter the commodity, up to 60 characters."),
  capital: decimal(2, "Enter an amount above zero, such as 100,000,000.", (n) => n > 0),
  expected: z.union([
    z.string().regex(/^\s*$/).transform(() => null),
    decimal(3, VOLUME, (n) => n > 0),
  ], { error: VOLUME }),
  unit: text(12, "Enter the unit, such as MT."),
  threshold: decimal(2, "Enter a percentage from 0 to 100.", (n) => n <= 100),
});

export type NewTransaction = z.output<typeof schema>;
export type Field = keyof NewTransaction;
export type Values = Record<Field, string>;

/** What was typed, plus either the checked values or a message for each field that needs fixing. */
function read<Key extends Field, Checked>(fields: { shape: Record<Key, unknown>; safeParse: (values: unknown) => z.ZodSafeParseResult<Checked> }, form: FormData) {
  const values = Object.fromEntries((Object.keys(fields.shape) as Key[]).map((field) => {
    const typed = form.get(field);
    return [field, typeof typed === "string" ? typed.slice(0, 200) : ""];
  })) as Record<Key, string>;
  const parsed = fields.safeParse(values);
  const errors: Partial<Record<Key, string>> = {};
  if (parsed.success) return { values, checked: parsed.data, errors };
  for (const { path, message } of parsed.error.issues) errors[path[0] as Key] ??= message;
  return { values, checked: null, errors };
}

export function readNewTransaction(form: FormData) {
  const { checked, ...rest } = read(schema, form);
  return { ...rest, transaction: checked };
}

/** The two figures that verified procurement is measured against. They can change after a transaction is created. */
const terms = schema.pick({ expected: true, threshold: true });
export type TermsValues = Record<keyof z.output<typeof terms>, string>;
export function readTerms(form: FormData) {
  const { checked, ...rest } = read(terms, form);
  return { ...rest, terms: checked };
}

/** What a change of terms was decided on: the terms, and the verified volume they were judged against. */
export const seenTerms = z.object({
  expected_volume: z.number().nullable(), deviation_threshold_pct: z.number(), actual_volume: z.number().nullable(),
});
export type SeenTerms = z.output<typeof seenTerms>;
