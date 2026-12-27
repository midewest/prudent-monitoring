import { z } from "zod";
import { blank, day, decimal, readForm, text } from "@/lib/form-values";
import { todayInLagos } from "@/lib/format";

const VOLUME = "Enter a volume above zero, such as 1,200.5, or leave this blank.";
const fields = z.object({
  investee: z.guid("Choose the investee."),
  investor: z.guid("Choose the investor."),
  commodity: text(60, "Enter the commodity, up to 60 characters."),
  activity: text(300, "Say what the business will do, in up to 300 characters."),
  starts: day("Enter the date it starts."),
  ends: day("Enter the date it ends."),
  capital: decimal(2, "Enter an amount above zero, such as 100,000,000.", (n) => n > 0),
  expected: z.union([blank, decimal(3, VOLUME, (n) => n > 0)], { error: VOLUME }),
  unit: text(12, "Enter the unit, such as MT."),
  threshold: decimal(2, "Enter a percentage from 0 to 100.", (n) => n <= 100),
});
const inOrder = ({ starts, ends }: { starts: string; ends: string }) => ends >= starts;
const OUT_OF_ORDER = { path: ["ends"], error: "It can't end before it starts." };

const schema = fields.refine(inOrder, OUT_OF_ORDER);
export type NewTransaction = z.output<typeof schema>;
export type Field = keyof NewTransaction;
export type Values = Record<Field, string>;

export function readNewTransaction(form: FormData) {
  const { checked, ...rest } = readForm(schema, form);
  return { ...rest, transaction: checked };
}

/** The two figures that verified procurement is measured against. They can change after a transaction is created. */
const terms = fields.pick({ expected: true, threshold: true });
export type TermsValues = Record<keyof z.output<typeof terms>, string>;
export function readTerms(form: FormData) {
  const { checked, ...rest } = readForm(terms, form);
  return { ...rest, terms: checked };
}

/** What a change of terms was decided on: the terms, and the verified volume they were judged against. */
export const seenTerms = z.object({
  expected_volume: z.number().nullable(), deviation_threshold_pct: z.number(), actual_volume: z.number().nullable(),
});
export type SeenTerms = z.output<typeof seenTerms>;

/** The prices a deal was planned on, and how large a fall in the market raises an alert. */
const PRICE = "Enter a price above zero, such as 940,000.";
const prices = z.object({
  purchase: decimal(2, PRICE, (n) => n > 0 && n < 1e15),
  selling: decimal(2, PRICE, (n) => n > 0 && n < 1e15),
  costs: decimal(2, "Enter an amount, or 0 if there are none.", (n) => n < 1e15),
  priced: day("Enter the day the prices were agreed.").refine((date) => date <= todayInLagos(), "This can't be after today."),
  alert: decimal(2, "Enter a percentage from 0 to 100.", (n) => n <= 100),
});
export type PricesField = keyof z.output<typeof prices>;
export type PricesValues = Record<PricesField, string>;
export function readPrices(form: FormData) {
  const { checked, ...rest } = readForm(prices, form);
  return { ...rest, prices: checked };
}
/** The prices as they were on screen, by their column names. */
export const seenPrices = z.object({
  purchase_price: z.number().nullable(), selling_price: z.number().nullable(), other_costs: z.number().nullable(),
  priced_on: z.string().nullable(), price_alert_pct: z.number(),
});
export type SeenPrices = z.output<typeof seenPrices>;
export const pricesAsTyped = (seen: SeenPrices): PricesValues => ({
  purchase: seen.purchase_price?.toString() ?? "", selling: seen.selling_price?.toString() ?? "", costs: seen.other_costs?.toString() ?? "",
  priced: seen.priced_on ?? "", alert: String(seen.price_alert_pct),
});

/** What a transaction is. The first five can be put right only until a report is published or a repayment recorded. */
const details = fields.pick({ investee: true, investor: true, commodity: true, capital: true, unit: true, activity: true, starts: true, ends: true }).refine(inOrder, OUT_OF_ORDER);
export type DetailsField = keyof z.output<typeof details>;
export type DetailsValues = Record<DetailsField, string>;
export const FIXED_LATER = ["investee", "investor", "commodity", "capital", "unit"] as const satisfies DetailsField[];

/** The details as they were on screen. The database compares them with what it holds before it saves anything. */
export const seenDetails = z.object({
  investee: z.string(), investor: z.string(), commodity: z.string(), capital: z.number(), unit: z.string(),
  activity: z.string().nullable(), starts: z.string().nullable(), ends: z.string().nullable(),
});
export type SeenDetails = z.output<typeof seenDetails>;

export const detailsAsTyped = (seen: SeenDetails): DetailsValues => ({
  ...seen, capital: String(seen.capital), activity: seen.activity ?? "", starts: seen.starts ?? "", ends: seen.ends ?? "",
});

/** A field the form left out, because it is fixed, keeps the value that was on screen. */
export function readDetails(form: FormData, seen: SeenDetails) {
  const whole = new FormData();
  for (const [field, value] of Object.entries(detailsAsTyped(seen))) whole.set(field, form.get(field) ?? value);
  const { checked, ...rest } = readForm(details, whole);
  return { ...rest, details: checked };
}
