import { z } from "zod";
import { DATASET, FIRST_MONTH, REFERENCES, seriesCode, UNUSUAL_CHANGE_PCT, type Reference } from "./references";

const VALUE = "VALUE_IN_EUROS", QUANTITY = "QUANTITY_IN_100KG", EU = "EU27_2020";
const DIMENSIONS = ["freq", "reporter", "partner", "product", "flow", "indicators", "time"] as const;
const distinct = (values: string[]) => [...new Set(values)];

/** The one request the app makes: every reference, every month since January 2024. */
export const REQUEST_URL = `https://ec.europa.eu/eurostat/api/comext/dissemination/statistics/1.0/data/${DATASET}?${new URLSearchParams([
  ["format", "JSON"], ["freq", "M"], ["reporter", EU],
  ...distinct(REFERENCES.map((r) => r.partner)).map((partner) => ["partner", partner]),
  ...distinct(REFERENCES.map((r) => r.product)).map((product) => ["product", product]),
  ["flow", "1"], ["indicators", VALUE], ["indicators", QUANTITY], ["sinceTimePeriod", FIRST_MONTH],
])}`;

export type Observation = {
  commodity: string; series_code: string; description: string;
  /** The first day of the month it covers. */
  month: string;
  /** Exactly as published: euros, and units of 100 kg. The database works the price out from these. */
  trade_value: number; trade_quantity: number;
  change_pct: number | null; implausible: boolean; unusual_move: boolean;
};
export type Problem = { commodity: string; month?: string; problem: string };
export type Answer =
  | { ok: true; publishedAt: string; observations: Observation[]; problems: Problem[] }
  /** unavailable: no usable answer came back. invalid: one did, but it isn't what we asked for. */
  | { ok: false; failure: "unavailable" | "invalid"; reason: string };

const names = z.object({ category: z.object({ index: z.record(z.string(), z.int().min(0)), label: z.record(z.string(), z.string()) }) });
const dataset = z.object({
  class: z.literal("dataset"), source: z.literal("ESTAT"),
  updated: z.string().transform((text) => new Date(text)).refine((date) => !Number.isNaN(date.getTime())),
  // Cells are checked one by one below, so that one bad figure costs only itself.
  value: z.record(z.string(), z.unknown()),
  id: z.array(z.string()), size: z.array(z.int().min(1)),
  dimension: z.record(z.string(), names),
  extension: z.object({ id: z.literal(DATASET) }),
});

const perTonne = (value: number, quantity: number) => value / (quantity / 10);
const usable = (cell: unknown): cell is number => typeof cell === "number" && Number.isFinite(cell) && cell > 0;
const invalid = (reason: string): Answer => ({ ok: false, failure: "invalid", reason });

/** Checks an answer from Eurostat and picks out the three references. Pure, so every case can be tested. */
export function readAnswer(body: unknown): Answer {
  const parsed = dataset.safeParse(body);
  if (!parsed.success) return invalid(`The answer wasn't in the expected format (${parsed.error.issues[0].path.join(".") || "whole answer"}).`);
  const { updated, value, id, size, dimension } = parsed.data;

  if (id.join() !== DIMENSIONS.join() || size.length !== id.length) return invalid("The answer's layout has changed.");
  for (const [i, key] of id.entries()) {
    const positions = Object.values(dimension[key]?.category.index ?? {});
    if (positions.length !== size[i] || new Set(positions).size !== size[i] || positions.some((p) => p >= size[i])) return invalid("The answer's layout has changed.");
  }
  const label = (key: string, code: string) => dimension[key].category.label[code];
  for (const [key, code, expected] of [["freq", "M", "Monthly"], ["flow", "1", "IMPORT"], ["indicators", VALUE, VALUE], ["indicators", QUANTITY, QUANTITY]]) {
    if (label(key, code) !== expected || !(code in dimension[key].category.index)) return invalid(`The answer isn't monthly EU imports in euros and units of 100 kg (${key}).`);
  }
  if (!(EU in dimension.reporter.category.index)) return invalid("The answer isn't for the EU as a whole.");

  const months = Object.keys(dimension.time.category.index).sort();
  if (months.some((month) => !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))) return invalid("The answer isn't by month.");
  /** The cell for one combination. The last dimension varies fastest. */
  const cell = (at: Record<string, string>) => value[id.reduce((n, key, i) => n * size[i] + dimension[key].category.index[at[key]], 0)];

  const observations: Observation[] = [], problems: Problem[] = [];
  for (const reference of REFERENCES) {
    const { commodity, product, partner } = reference;
    if (label("product", product) !== reference.productName || label("partner", partner) !== reference.partnerName
      || !(product in dimension.product.category.index) || !(partner in dimension.partner.category.index)) {
      problems.push({ commodity, problem: "wasn't in the answer under the name we expect" });
      continue;
    }
    const found: Observation[] = [];
    for (const month of months) {
      const at = { freq: "M", reporter: EU, partner, product, flow: "1", time: month };
      const [worth, weight] = [cell({ ...at, indicators: VALUE }), cell({ ...at, indicators: QUANTITY })];
      if (worth === undefined && weight === undefined) continue; // not published yet: Eurostat lists the coming months too
      if (!usable(worth) || !usable(weight)) { problems.push({ commodity, month, problem: "doesn't have both a value and a weight above zero" }); continue; }
      const [year, m] = month.split("-").map(Number);
      if (Date.UTC(year, m, 1) > updated.getTime()) { problems.push({ commodity, month, problem: "hadn't ended when this was published" }); continue; }
      found.push(check(reference, month, worth, weight, found.at(-1)));
    }
    if (found.length === 0) problems.push({ commodity, problem: "has no figures in the answer" });
    observations.push(...found);
  }
  if (observations.length === 0) return invalid(`There were no usable figures: ${problems.map((p) => `${p.commodity} ${p.problem}`).join("; ")}.`);
  return { ok: true, publishedAt: updated.toISOString(), observations, problems };
}

/** Two separate checks, so a figure can fail either, both or neither. Failing one never hides the other. */
function check(reference: Reference, month: string, worth: number, weight: number, before?: Observation): Observation {
  const price = perTonne(worth, weight), { min, max } = reference.plausible;
  // Against the last month that has a figure, which is nearly always the month before.
  const change = before ? Math.round((price / perTonne(before.trade_value, before.trade_quantity) - 1) * 1_000_000) / 10_000 : null;
  return {
    commodity: reference.commodity, series_code: seriesCode(reference), description: reference.description, month: `${month}-01`,
    trade_value: worth, trade_quantity: weight,
    change_pct: change,
    implausible: price < min || price > max,
    unusual_move: change !== null && Math.abs(change) > UNUSUAL_CHANGE_PCT,
  };
}

/** Eurostat usually answers in a second or two, but has taken 12. */
const TIME_LIMIT_MS = 15_000;
const LARGEST_ANSWER = 500_000; // Three years of all three is about 8 KB.
const unavailable = (reason: string): Answer => ({ ok: false, failure: "unavailable", reason });

async function attempt(get: typeof fetch): Promise<{ answer: Answer; retry: boolean }> {
  try {
    const response = await get(REQUEST_URL, {
      headers: { accept: "application/json" }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIME_LIMIT_MS),
    });
    if (!response.ok) return { answer: unavailable(`Eurostat answered with error ${response.status}.`), retry: response.status >= 500 };
    let text = "";
    const reader = response.body?.getReader(), decoder = new TextDecoder();
    for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
      text += decoder.decode(part.value, { stream: true });
      if (text.length > LARGEST_ANSWER) {
        await reader?.cancel();
        return { answer: invalid("The answer was far larger than expected."), retry: false };
      }
    }
    let body: unknown;
    try { body = JSON.parse(text); } catch { return { answer: invalid("The answer wasn't readable data."), retry: false }; }
    return { answer: readAnswer(body), retry: false };
  } catch (error) {
    const late = error instanceof Error && error.name === "TimeoutError";
    return { answer: unavailable(late ? "Eurostat didn't answer in time." : "We couldn't reach Eurostat."), retry: true };
  }
}

/** Asks Eurostat, once more after a dropped connection, a slow answer or a fault at their end. Never throws. */
export async function fetchReferences(get: typeof fetch = fetch, pauseMs = 1_000): Promise<Answer> {
  const first = await attempt(get);
  if (!first.retry) return first.answer;
  await new Promise((resolve) => setTimeout(resolve, pauseMs));
  return (await attempt(get)).answer;
}
