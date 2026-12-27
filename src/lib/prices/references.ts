/** Where figures come from. See docs/commodity-prices.md for why each was chosen and what its licence asks. */
export const SOURCES = {
  eurostat: {
    /** Eurostat's detailed trade data: EU imports by product and origin. */
    name: "Eurostat", saved: "Eurostat, dataset DS-045409",
    /** Its metadata, section 14.1: a month's trade is out about 46 days after it ends. */
    publishedAfterDays: 46,
    how: "Price per tonne worked out by Prudent from the published value and weight.",
  },
  imf: {
    name: "IMF", saved: "International Monetary Fund, Primary Commodity Prices",
    /** The IMF states no day. November 2026 was out on 11 December, so this leaves room for a slower month. */
    publishedAfterDays: 20,
    how: "The monthly average, as the IMF publishes it.",
  },
} as const;
export type SourceKey = keyof typeof SOURCES;

export const DATASET = "DS-045409", IMF_FLOW = "IMF.RES,PCPS";
export const FIRST_MONTH = "2024-01";

type Shared = {
  /** The transaction commodity it is shown for. */
  commodity: string;
  currency: "EUR" | "USD";
  /** What the figure is, in full. Saved with every figure. */
  description: string;
  /** What it can't be used for. Always shown beside the figure. */
  limitation: string;
  /** Set when the figure is for a different product from the one financed, so the limitation needs to stand out. */
  notComparable?: string;
  /**
   * The one reference that a deal's prices are compared with, and whose falls raise alerts. A commodity has one at
   * most. private.benchmark_series() in the database names the same ones.
   */
  benchmark: boolean;
  /** Per tonne, in its own currency. Outside this a figure is held until a person has looked at it. */
  plausible: { min: number; max: number };
};
export type EurostatReference = Shared & {
  source: "eurostat"; product: string; partner: string;
  /** Eurostat's own names for them. An answer that calls them anything else is refused. */
  productName: string; partnerName: string;
};
export type ImfReference = Shared & { source: "imf"; indicator: string };
export type Reference = EurostatReference | ImfReference;

/**
 * The plausible ranges are roughly a quarter of the lowest and four times the highest monthly figure since January
 * 2024, so they catch a wrong unit or a misplaced decimal and leave real market moves to the separate check below.
 */
export const REFERENCES: readonly Reference[] = [
  {
    source: "eurostat", commodity: "Sesame", product: "120740", partner: "NG", currency: "EUR", benchmark: true,
    productName: "Sesamum seeds, whether or not broken", partnerName: "Nigeria",
    description: "Nigerian-origin sesame: EU import unit value, not a Nigerian domestic market price.",
    limitation: "It includes freight and insurance to the EU border, and reflects contracts agreed earlier.",
    plausible: { min: 250, max: 9_000 },
  },
  {
    source: "imf", commodity: "Soybeans", indicator: "PSOYB", currency: "USD", benchmark: true,
    description: "Soybeans: world market price, from the nearest Chicago futures contract. Not a Nigerian price.",
    limitation: "It is for United States No. 2 yellow soybeans, before freight to anywhere else.",
    plausible: { min: 90, max: 2_000 },
  },
  {
    source: "eurostat", commodity: "Soybeans", product: "1201", partner: "EXT_EU27_2020", currency: "EUR", benchmark: false,
    productName: "Soya beans, whether or not broken", partnerName: "Extra-EU27 (from 2020)",
    description: "Soybeans: unit value of EU imports from all countries outside the EU, not a Nigerian-origin price.",
    limitation: "Very little of this comes from Nigeria. It includes freight and insurance to the EU border, and reflects contracts agreed earlier.",
    plausible: { min: 90, max: 2_000 },
  },
  {
    source: "eurostat", commodity: "Lithium", product: "283691", partner: "EXT_EU27_2020", currency: "EUR", benchmark: false,
    productName: "Lithium carbonates", partnerName: "Extra-EU27 (from 2020)",
    description: "Lithium carbonate: unit value of EU imports from all countries outside the EU.",
    limitation: "It shows the direction of the refined lithium market only, and swings with a small mix of shipments.",
    notComparable: "Not comparable with lithium ore or spodumene. Carbonate is a refined chemical worth many times more. Never use this figure as a valuation benchmark.",
    plausible: { min: 2_000, max: 85_000 },
  },
];
export const EUROSTAT = REFERENCES.filter((r) => r.source === "eurostat"), IMF = REFERENCES.filter((r) => r.source === "imf");

/** A month-on-month change larger than this, up or down, is flagged. It is still shown. */
export const UNUSUAL_CHANGE_PCT = 30;

/** The exact series, in its source's own terms. */
export const seriesCode = (reference: Reference) => (reference.source === "eurostat"
  ? `${DATASET}:M.EU27_2020.${reference.partner}.${reference.product}.1` : `${IMF_FLOW}:G001.${reference.indicator}.USD.M`);

/** The benchmark first. Only an exact name, ignoring case: "Lithium ore" must not be given a price for something else. */
export const referencesFor = (commodity: string) => REFERENCES
  .filter((reference) => reference.commodity.toLowerCase() === commodity.trim().toLowerCase())
  .toSorted((a, b) => Number(b.benchmark) - Number(a.benchmark));
export const benchmarkFor = (commodity: string) => referencesFor(commodity).find((reference) => reference.benchmark);

/** The commodities there is any reference for, each once. */
export const COMMODITIES = [...new Set(REFERENCES.map((reference) => reference.commodity))];
