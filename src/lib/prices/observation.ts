import type { Failure, Problem } from "./ask";
import { seriesCode, UNUSUAL_CHANGE_PCT, type Reference } from "./references";

/** What was published: a value and weight that the database works the price out from, or the price itself. */
type Published = { trade_value: number; trade_quantity: number } | { quoted_price: number };
export type Observation = Published & {
  commodity: string; series_code: string; description: string;
  /** The first day of the month it covers. */
  month: string;
  change_pct: number | null; implausible: boolean; unusual_move: boolean;
};
export type Answer = { ok: true; publishedAt: string; observations: Observation[]; problems: Problem[] } | Failure;

export const isMonth = (month: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
export const usable = (cell: unknown): cell is number => typeof cell === "number" && Number.isFinite(cell) && cell > 0;
/** Whether a month had ended by then. A figure published before its month is over isn't for the whole of it. */
export const hadEnded = (month: string, at: Date) => {
  const [year, m] = month.split("-").map(Number);
  return Date.UTC(year, m, 1) <= at.getTime();
};
/** Euros, and units of 100 kg, of which ten make a tonne. */
const perTonne = (figure: Published) => ("quoted_price" in figure ? figure.quoted_price : figure.trade_value / (figure.trade_quantity / 10));

/** Two separate checks, so a figure can fail either, both or neither. Failing one never hides the other. */
export function check(reference: Reference, month: string, published: Published, before?: Observation): Observation {
  const price = perTonne(published), { min, max } = reference.plausible;
  // Against the last month that has a figure, which is nearly always the month before.
  const change = before ? Math.round((price / perTonne(before) - 1) * 1_000_000) / 10_000 : null;
  return {
    commodity: reference.commodity, series_code: seriesCode(reference), description: reference.description, month: `${month}-01`,
    ...published,
    change_pct: change,
    implausible: price < min || price > max,
    unusual_move: change !== null && Math.abs(change) > UNUSUAL_CHANGE_PCT,
  };
}

export const noneUsable = (problems: Problem[]) => `There were no usable figures: ${problems.map((p) => `${p.commodity} ${p.problem}`).join("; ")}.`;
