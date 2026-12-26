import "server-only";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { freshness } from "./freshness";
import { referenceFor, REFERENCES, seriesCode, type Reference } from "./references";

// Read as the signed-in user. Row-level security gives investors and investees only real figures that
// are on display; Prudent also gets the held, rejected, withdrawn and simulated ones. Every query says what it wants too.
const figure = z
  .object({
    id: z.string(), price: z.number(), currency: z.string(), unit: z.string(), observed_at: z.string(), published_at: z.string(), fetched_at: z.string(),
    description: z.string(), source: z.string(), source_url: z.string(), series_code: z.string(),
    change_pct: z.number().nullable(), implausible: z.boolean(), unusual_move: z.boolean(),
    review_decision: z.enum(["accepted", "rejected"]).nullable(), reviewed_at: z.string().nullable(), withdrawn_at: z.string().nullable(), is_published: z.boolean(),
  })
  .transform((row) => ({
    id: row.id, price: row.price, currency: row.currency, unit: row.unit, series: row.series_code,
    month: new Date(row.observed_at).toISOString().slice(0, 7),
    publishedAt: row.published_at, savedAt: row.fetched_at,
    description: row.description, source: row.source, sourceUrl: row.source_url,
    /** Against the figure before it, in per cent. */
    change: row.change_pct,
    implausible: row.implausible, unusual: row.unusual_move,
    decision: row.review_decision, reviewedAt: row.reviewed_at,
    /** When someone took it off display. That doesn't mean it is wrong. */
    withdrawnAt: row.withdrawn_at,
    /** Whether investors and investees can see it. */
    shown: row.is_published,
  }));
export type Figure = z.output<typeof figure>;

const COLUMNS = `id, price, currency, unit, observed_at, published_at, fetched_at, description, source, source_url, series_code,
  change_pct, implausible, unusual_move, review_decision, reviewed_at, withdrawn_at, is_published`;

export type MarketReference =
  | { status: "none"; commodity: string } // no reference exists for this commodity
  | { status: "empty"; reference: Reference } // one does, but no figure is saved
  | { status: "unavailable"; reference: Reference } // it couldn't be read just now
  | { status: "ok"; reference: Reference; figure: Figure; freshness: ReturnType<typeof freshness> };

/**
 * The latest usable figure for a commodity. These figures are for information only, so a failure to read
 * them is reported in their own panel and never takes down the page with the money on it.
 */
export async function getMarketReference(commodity: string, now = new Date()): Promise<MarketReference> {
  const reference = referenceFor(commodity);
  if (!reference) return { status: "none", commodity };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("commodity_prices").select(COLUMNS)
    .eq("series_code", seriesCode(reference)).eq("is_published", true)
    .order("observed_at", { ascending: false }).order("published_at", { ascending: false }) // the newest release of the newest month
    .limit(1);
  const parsed = z.array(figure).safeParse(data);
  if (error || !parsed.success) {
    console.error("Could not load a market reference:", error?.message ?? "unexpected data");
    return { status: "unavailable", reference };
  }
  const [latest] = parsed.data;
  return latest ? { status: "ok", reference, figure: latest, freshness: freshness(latest.month, now) } : { status: "empty", reference };
}

const simulated = z
  .object({ id: z.string(), commodity: z.string(), price: z.number(), currency: z.string(), unit: z.string(), source: z.string(), fetched_at: z.string() })
  .transform(({ fetched_at, ...row }) => ({ ...row, addedAt: fetched_at }));

/** Every real figure, newest first. Each release adds rows, so they are read a page at a time. */
async function readFigures(supabase: Awaited<ReturnType<typeof createClient>>, size = 1000) {
  const rows: Figure[] = [];
  for (let page = 0; ; page++) {
    const { data, error } = await supabase.from("commodity_prices").select(COLUMNS).eq("is_simulated", false)
      .order("observed_at", { ascending: false }).order("published_at", { ascending: false }).order("series_code")
      .range(page * size, (page + 1) * size - 1);
    if (error) throw new Error(`Could not load market references: ${error.message}`);
    rows.push(...z.array(figure).parse(data));
    if (data.length < size) return rows;
  }
}

/** The first figure listed for each month of each series. Lists are newest release first. */
const newestOf = (figures: Figure[]) => figures.filter((f, i) => i === figures.findIndex((g) => g.series === f.series && g.month === f.month));

/** For Prudent: the newest release of every month, newest month first, and simulated records kept apart from them. */
export async function listPrices() {
  const supabase = await createClient();
  const [figures, madeUp] = await Promise.all([
    readFigures(supabase),
    supabase.from("commodity_prices").select("id, commodity, price, currency, unit, source, fetched_at").eq("is_simulated", true).order("fetched_at", { ascending: false }),
  ]);
  if (madeUp.error) throw new Error(`Could not load market references: ${madeUp.error.message}`);
  const newest = newestOf(figures);
  // A decision is worth making on a month's newest release, and on an earlier one that is on display because
  // the newest isn't. The rest have been replaced.
  const onDisplay = newestOf(figures.filter((f) => f.shown));
  const current = new Set([...newestOf(figures.filter((f) => !f.withdrawnAt)), ...onDisplay]);
  const isFlagged = (f: Figure) => f.implausible || f.unusual;
  const flagged = figures.filter((f) => current.has(f) && isFlagged(f));
  return {
    figures: newest, revisions: figures.length - newest.length, simulated: z.array(simulated).parse(madeUp.data),
    toReview: flagged.filter((f) => f.decision === null), reviewed: flagged.filter((f) => f.decision !== null),
    withdrawable: onDisplay.filter((f) => !isFlagged(f)), withdrawn: figures.filter((f) => f.withdrawnAt !== null),
  };
}

export const commodityOf = (series: string) => REFERENCES.find((reference) => seriesCode(reference) === series)?.commodity ?? series;
