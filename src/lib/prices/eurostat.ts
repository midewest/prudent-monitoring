import { z } from "zod";
import { ask, invalid, parsed, type Problem } from "./ask";
import { check, hadEnded, isMonth, noneUsable, usable, type Answer, type Observation } from "./observation";
import { DATASET, EUROSTAT, FIRST_MONTH } from "./references";

const VALUE = "VALUE_IN_EUROS", QUANTITY = "QUANTITY_IN_100KG", EU = "EU27_2020";
const DIMENSIONS = ["freq", "reporter", "partner", "product", "flow", "indicators", "time"] as const;
const distinct = (values: string[]) => [...new Set(values)];

/** The one request the app makes: every reference, every month since January 2024. */
export const REQUEST_URL = `https://ec.europa.eu/eurostat/api/comext/dissemination/statistics/1.0/data/${DATASET}?${new URLSearchParams([
  ["format", "JSON"], ["freq", "M"], ["reporter", EU],
  ...distinct(EUROSTAT.map((r) => r.partner)).map((partner) => ["partner", partner]),
  ...distinct(EUROSTAT.map((r) => r.product)).map((product) => ["product", product]),
  ["flow", "1"], ["indicators", VALUE], ["indicators", QUANTITY], ["sinceTimePeriod", FIRST_MONTH],
])}`;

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

/** Checks an answer from Eurostat and picks out each reference. Pure, so every case can be tested. */
export function readAnswer(body: unknown): Answer {
  const read = dataset.safeParse(body);
  if (!read.success) return invalid(`The answer wasn't in the expected format (${read.error.issues[0].path.join(".") || "whole answer"}).`);
  const { updated, value, id, size, dimension } = read.data;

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
  if (!months.every(isMonth)) return invalid("The answer isn't by month.");
  /** The cell for one combination. The last dimension varies fastest. */
  const cell = (at: Record<string, string>) => value[id.reduce((n, key, i) => n * size[i] + dimension[key].category.index[at[key]], 0)];

  const observations: Observation[] = [], problems: Problem[] = [];
  for (const reference of EUROSTAT) {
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
      if (!hadEnded(month, updated)) { problems.push({ commodity, month, problem: "hadn't ended when this was published" }); continue; }
      found.push(check(reference, month, { trade_value: worth, trade_quantity: weight }, found.at(-1)));
    }
    if (found.length === 0) problems.push({ commodity, problem: "has no figures in the answer" });
    observations.push(...found);
  }
  if (observations.length === 0) return invalid(noneUsable(problems));
  return { ok: true, publishedAt: updated.toISOString(), observations, problems };
}

/** Three years of all three is about 8 KB. */
const LARGEST_ANSWER = 500_000;

/** Every figure Eurostat has for the references, checked. Never throws. */
export async function fetchReferences(get?: typeof fetch, pauseMs?: number): Promise<Answer> {
  const answer = await ask("Eurostat", { url: REQUEST_URL, accept: "application/json", largest: LARGEST_ANSWER }, { get, pauseMs });
  if (!answer.ok) return answer;
  const json = parsed(answer.text);
  return json.ok ? readAnswer(json.body) : json;
}
