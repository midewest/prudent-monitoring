import { z } from "zod";
import { blank, readForm, text } from "@/lib/form-values";

const optional = (max: number) => z.union([blank, text(max, `Use up to ${max} characters.`)], { error: `Use up to ${max} characters.` });
const EMAIL = "Enter an email address, such as name@business.com, or leave this blank.";
/** Named as the database names them, so what is typed, saved and compared is the same list. */
const profile = z.object({
  name: text(80, "Enter the business's name, up to 80 characters."),
  sector: text(80, "Enter its sector, such as Agricultural commodities."),
  location: text(80, "Enter where it operates, such as Kano, Kano State."),
  registration_number: optional(40),
  contact_name: optional(80),
  contact_email: z.union([blank, z.string().trim().max(120, EMAIL).pipe(z.email(EMAIL))], { error: EMAIL }),
});
export type InvesteeField = keyof z.output<typeof profile>;
export type InvesteeValues = Record<InvesteeField, string>;

export function readInvestee(form: FormData) {
  const { checked, ...rest } = readForm(profile, form);
  return { ...rest, investee: checked };
}

/** A profile as it was on screen when someone started to edit it. */
export const seenInvestee = z.object({
  name: z.string(), sector: z.string().nullable(), location: z.string().nullable(), registration_number: z.string().nullable(),
  contact_name: z.string().nullable(), contact_email: z.string().nullable(),
});
export type SeenInvestee = z.output<typeof seenInvestee>;
