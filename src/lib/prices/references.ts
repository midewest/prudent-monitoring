/** Eurostat's detailed trade data: EU imports by product and origin. See docs/commodity-prices.md. */
export const DATASET = "DS-045409";
export const SOURCE = `Eurostat, dataset ${DATASET}`;
export const FIRST_MONTH = "2024-01";

export type Reference = {
  /** The transaction commodity it is shown for. */
  commodity: string;
  product: string; partner: string;
  /** Eurostat's own names for them. An answer that calls them anything else is refused. */
  productName: string; partnerName: string;
  /** What the figure is, in full. Saved with every figure. */
  description: string;
  /** What it can't be used for. Always shown beside the figure. */
  limitation: string;
  /** Set when the figure is for a different product from the one financed, so the limitation needs to stand out. */
  notComparable?: string;
  /** Euros per tonne. Outside this a figure is held until a person has looked at it. */
  plausible: { min: number; max: number };
};

/**
 * One reference per commodity. The plausible ranges are roughly a quarter of the lowest and four times
 * the highest monthly figure since January 2024, so they catch a wrong unit or a misplaced decimal and
 * leave real market moves to the separate check below.
 */
export const REFERENCES: readonly Reference[] = [
  {
    commodity: "Sesame", product: "120740", partner: "NG",
    productName: "Sesamum seeds, whether or not broken", partnerName: "Nigeria",
    description: "Nigerian-origin sesame: EU import unit value, not a Nigerian domestic market price.",
    limitation: "It includes freight and insurance to the EU border, and reflects contracts agreed earlier.",
    plausible: { min: 250, max: 9_000 },
  },
  {
    commodity: "Soybeans", product: "1201", partner: "EXT_EU27_2020",
    productName: "Soya beans, whether or not broken", partnerName: "Extra-EU27 (from 2020)",
    description: "Soybeans: unit value of EU imports from all countries outside the EU, not a Nigerian-origin price.",
    limitation: "Very little of this comes from Nigeria. It includes freight and insurance to the EU border, and reflects contracts agreed earlier.",
    plausible: { min: 90, max: 2_000 },
  },
  {
    commodity: "Lithium", product: "283691", partner: "EXT_EU27_2020",
    productName: "Lithium carbonates", partnerName: "Extra-EU27 (from 2020)",
    description: "Lithium carbonate: unit value of EU imports from all countries outside the EU.",
    limitation: "It shows the direction of the refined lithium market only, and swings with a small mix of shipments.",
    notComparable: "Not comparable with lithium ore or spodumene. Carbonate is a refined chemical worth many times more. Never use this figure as a valuation benchmark.",
    plausible: { min: 2_000, max: 85_000 },
  },
];

/** A month-on-month change larger than this, up or down, is flagged. It is still shown. */
export const UNUSUAL_CHANGE_PCT = 30;

export const seriesCode = ({ partner, product }: Pick<Reference, "partner" | "product">) => `${DATASET}:M.EU27_2020.${partner}.${product}.1`;

/** Only an exact name, ignoring case: "Lithium ore" must not be given a price for something else. */
export const referenceFor = (commodity: string) =>
  REFERENCES.find((reference) => reference.commodity.toLowerCase() === commodity.trim().toLowerCase());
