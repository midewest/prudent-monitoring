// Core business logic for Prudent Monitoring.
// Keep all financial/operational math here; import it everywhere. Never hardcode totals.
// All amounts are in a single currency (Naira). Callers must keep currencies consistent.

export interface Repayment {
  /** Negative for a reversal, which takes an earlier repayment back out. */
  amount: number;
}

export interface Position {
  capitalDeployed: number;
  repayments: Repayment[];
}

// Added in whole kobo. In decimal fractions, 0.3 - 0.1 comes out just under 0.2, which would refuse a
// valid final repayment of 0.20.
const toKobo = (amount: number) => Math.round(amount * 100);
const sum = (amounts: number[]) => amounts.reduce((total, amount) => total + toKobo(amount), 0) / 100;

/** Total repaid on one transaction, less anything reversed. */
export const totalRepaid = (repayments: Repayment[]) => sum(repayments.map((r) => r.amount));

/** Outstanding principal for one transaction = capital deployed - sum of repayments. */
export function outstandingExposure(
  capitalDeployed: number,
  repayments: Repayment[],
): number {
  return (toKobo(capitalDeployed) - toKobo(totalRepaid(repayments))) / 100;
}

/** Total outstanding exposure for an investor across their transactions. */
export function investorExposure(transactions: Position[]): number {
  return portfolioTotals(transactions).outstanding;
}

/** Deployed, repaid and outstanding across any set of transactions. */
export function portfolioTotals(transactions: Position[]) {
  return {
    deployed: sum(transactions.map((t) => t.capitalDeployed)),
    repaid: sum(transactions.map((t) => totalRepaid(t.repayments))),
    outstanding: sum(transactions.map((t) => outstandingExposure(t.capitalDeployed, t.repayments))),
  };
}

/** Procurement deviation as a percentage of expected volume. */
export function deviationPct(expectedVolume: number, actualVolume: number): number {
  if (!(expectedVolume > 0)) {
    throw new Error("expectedVolume must be greater than 0");
  }
  // Trims floating-point noise for display. isProcurementRisk decides exactly, without this.
  return Number((((expectedVolume - actualVolume) / expectedVolume) * 100).toFixed(9));
}

/**
 * Whether a procurement shortfall breaches the configured threshold.
 * Only call this with VERIFIED actual volume when driving investor-facing alerts.
 */
export function isProcurementRisk(
  expectedVolume: number,
  actualVolume: number,
  thresholdPct: number,
): boolean {
  if (!(expectedVolume > 0)) {
    throw new Error("expectedVolume must be greater than 0");
  }
  // (expected - actual) / expected x 100 > threshold, multiplied out in whole thousandths of a unit and
  // hundredths of a percent. Exact, like the database, so the two can never disagree about an alert.
  const [expected, actual] = [expectedVolume, actualVolume].map((volume) => BigInt(Math.round(volume * 1000)));
  return (expected - actual) * BigInt(10_000) > BigInt(Math.round(thresholdPct * 100)) * expected;
}

export type Procurement =
  | { status: "no-target" }
  | { status: "unverified" }
  | { status: "within" | "breach"; shortfallPct: number };

/** Where a transaction stands on procurement. `verifiedVolume` is null until a report is published. */
export function procurement(
  expectedVolume: number | null,
  verifiedVolume: number | null,
  thresholdPct: number,
): Procurement {
  if (expectedVolume === null) return { status: "no-target" };
  if (verifiedVolume === null) return { status: "unverified" };
  return {
    status: isProcurementRisk(expectedVolume, verifiedVolume, thresholdPct) ? "breach" : "within",
    shortfallPct: deviationPct(expectedVolume, verifiedVolume),
  };
}

/**
 * What selling a volume of goods should earn at a given price, before tax and finance costs. An estimate: only the
 * volume can be verified. `price`, `purchase` and `otherCosts` are per unit of goods, in naira.
 */
export function saleEstimate({ volume, price, purchase, otherCosts }: { volume: number; price: number; purchase: number; otherCosts: number }) {
  const sales = toKobo(volume * price), costs = toKobo(volume * purchase) + toKobo(volume * otherCosts);
  return { sales: sales / 100, costs: costs / 100, profit: (sales - costs) / 100, marginPct: sales > 0 ? ((sales - costs) / sales) * 100 : null };
}

/** How far one price is above another, in per cent. Negative means below. */
export const gapPct = (price: number, against: number) => (price / against - 1) * 100;

/**
 * What the outstanding principal rests on: the goods at the market's price. `cover` is their value over the principal, and
 * `fallPct` how far the price can fall before they are worth less than it (negative if they already are). Null once repaid.
 */
export function priceExposure({ volume, price, outstanding }: { volume: number; price: number; outstanding: number }) {
  const value = toKobo(volume * price) / 100;
  return { value, cover: outstanding > 0 ? value / outstanding : null, fallPct: outstanding > 0 && value > 0 ? (1 - outstanding / value) * 100 : null };
}

/** Validate a repayment before recording it. Returns an error message, or null if valid. */
export function validateRepayment(args: {
  amount: number;
  outstanding: number;
}): string | null {
  const { amount, outstanding } = args;
  if (!Number.isFinite(amount) || amount <= 0) {
    return "Repayment must be greater than zero.";
  }
  if (amount > outstanding) {
    return "Repayment cannot exceed the outstanding principal.";
  }
  return null;
}

export const MILESTONE_STATES = ["overdue", "upcoming", "met", "withdrawn"] as const;
export type MilestoneState = (typeof MILESTONE_STATES)[number];

/**
 * How a milestone stands. One with a target is met by the transaction's own figures: verified procurement, or
 * everything repaid so far, less reversals. So a correction to either moves it back by itself. Any other is met once a
 * published report confirms it. `today` and `dueDate` are calendar days such as 2027-01-31, and the due day itself still counts.
 */
export function milestoneProgress(
  milestone: { status: "pending" | "completed" | "withdrawn"; dueDate: string; targetVolume: number | null; targetRepaid: number | null },
  figures: { verifiedVolume: number | null; repaid: number },
  today: string,
): { state: MilestoneState; reached: number | null; pct: number | null } {
  const { status, dueDate, targetVolume, targetRepaid } = milestone;
  const target = targetVolume ?? targetRepaid;
  const reached = targetVolume !== null ? figures.verifiedVolume ?? 0 : targetRepaid !== null ? figures.repaid : null;
  // Compared in whole thousandths, like the volumes and kobo they come from.
  const met = target === null || reached === null ? status === "completed" : Math.round(reached * 1000) >= Math.round(target * 1000);
  return {
    state: status === "withdrawn" ? "withdrawn" : met ? "met" : dueDate < today ? "overdue" : "upcoming",
    reached,
    pct: target === null || reached === null ? null : Math.min(Math.max((reached / target) * 100, 0), 100),
  };
}
