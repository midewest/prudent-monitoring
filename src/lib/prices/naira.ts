/** What one euro was worth in a month, in each currency we have a rate for. */
export type RatesByMonth = Map<string, { NGN?: number; USD?: number }>;

/**
 * A reference price per tonne in naira, to the kobo, at the official rate for the month it covers. Null without that rate:
 * another month's would mix a currency move into the price. Mirrors private.reference_in_naira() in the database.
 */
export function inNaira({ price, currency, month }: { price: number; currency: string; month: string }, rates: RatesByMonth): number | null {
  const { NGN, USD } = rates.get(month) ?? {};
  const own = currency === "EUR" ? 1 : currency === "USD" ? USD : undefined;
  return NGN === undefined || own === undefined ? null : Math.round((price * NGN / own) * 100) / 100;
}

const TONNES: Record<string, number> = { mt: 1, t: 1, ton: 1, tons: 1, tonne: 1, tonnes: 1, "metric tonnes": 1, "metric tonne": 1, "metric tons": 1, "metric ton": 1, kg: 0.001, kgs: 0.001, kilogram: 0.001, kilograms: 0.001 };
/** How much of a tonne one unit of a transaction's goods is. Null for bags, litres and the like, which have no fixed weight. */
export const tonnesPer = (unit: string): number | null => TONNES[unit.trim().toLowerCase()] ?? null;
