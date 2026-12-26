/** Eurostat publishes a month's trade about 46 days after it ends (its metadata, section 14.1). */
export const PUBLISHED_AFTER_DAYS = 46;
/**
 * How late a release may be before the month before it counts as behind. One whole monthly cycle, so a
 * release delayed by holidays or a late national return never makes a normal figure look old.
 */
export const GRACE_DAYS = 30;

const DAY = 86_400_000;
/** "2026-10" as a count of months, so months can be subtracted. */
const count = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
const name = (months: number) => `${Math.floor(months / 12)}-${String((months % 12) + 1).padStart(2, "0")}`;

/** The latest month whose figures should be out by now, allowing for the grace period. Dates are in UTC. */
export function expectedMonth(now: Date): string {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const cutoff = new Date(today - (PUBLISHED_AFTER_DAYS + GRACE_DAYS) * DAY); // the last day of a month that is due
  const endsHere = new Date(cutoff.getTime() + DAY).getUTCDate() === 1;
  return name(cutoff.getUTCFullYear() * 12 + cutoff.getUTCMonth() - (endsHere ? 0 : 1));
}

export type Freshness = "current" | "older" | "stale";

/** Judged only by the month a figure covers. Fetching an old figure today does not make it current. */
export function freshness(month: string, now: Date): Freshness {
  const behind = count(expectedMonth(now)) - count(month);
  return behind <= 0 ? "current" : behind === 1 ? "older" : "stale";
}
