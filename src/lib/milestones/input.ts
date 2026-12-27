import { z } from "zod";
import { blank, day, decimal, readForm, text } from "@/lib/form-values";

/** What decides that a milestone has been met. */
export const MEASURES = ["report", "volume", "repaid"] as const;
export type Measure = (typeof MEASURES)[number];

const VOLUME = "Enter a volume above zero, such as 100.", AMOUNT = "Enter an amount above zero, such as 50,000,000.";
const fields = z.object({
  title: text(120, "Say what should have happened, in up to 120 characters."),
  measure: z.enum(MEASURES, "Choose what will show it has been met."),
  volume: z.union([blank, decimal(3, VOLUME, (n) => n > 0)], { error: VOLUME }),
  repaid: z.union([blank, decimal(2, AMOUNT, (n) => n > 0)], { error: AMOUNT }),
  due: day("Enter the date it is due."),
});
// Only the target that was asked for counts. The other may still hold something typed before the choice changed.
const schema = fields.superRefine((values, context) => {
  if (values.measure === "volume" && values.volume === null) context.addIssue({ code: "custom", path: ["volume"], message: VOLUME });
  if (values.measure === "repaid" && values.repaid === null) context.addIssue({ code: "custom", path: ["repaid"], message: AMOUNT });
});
export type MilestoneField = keyof z.output<typeof fields>;
export type MilestoneValues = Record<MilestoneField, string>;

export function readMilestone(form: FormData) {
  const { checked, ...rest } = readForm(schema, form);
  return {
    ...rest,
    milestone: checked && {
      title: checked.title, due_date: checked.due,
      target_volume: checked.measure === "volume" ? checked.volume : null,
      target_repaid: checked.measure === "repaid" ? checked.repaid : null,
    },
  };
}

const completion = z.object({ report: z.guid("Choose the report that confirms it."), completed: day("Enter the date it was completed.") });
export type CompletionValues = Record<keyof z.output<typeof completion>, string>;
export const readCompletion = (form: FormData) => readForm(completion, form);
