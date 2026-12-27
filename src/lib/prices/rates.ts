import { z } from "zod";
import { ask, invalid, parsed, type Failure, type Problem } from "./ask";
import { FIRST_MONTH } from "./references";

/** The European Commission's official accounting rate for each month: what one euro is worth. */
export const RATES_SOURCE = "European Commission, InforEuro monthly rates";
export const RATES_PAGE = "https://commission.europa.eu/funding-tenders/procedures-guidelines-tenders/information-contractors-and-beneficiaries/exchange-rate-inforeuro_en";
/** A rate outside these is a mistake in the answer, not a market move, and would make every naira figure wrong. */
const PLAUSIBLE = { NGN: [300, 10_000], USD: [0.5, 2] } as const;
export type Currency = keyof typeof PLAUSIBLE;
export const CURRENCIES = Object.keys(PLAUSIBLE) as Currency[];
export const ratesUrl = (currency: Currency) => `https://ec.europa.eu/budg/inforeuro/api/public/currencies/${currency}?lang=EN`;

export type Rate = { currency: Currency; month: string; per_euro: number };
export type Rates = { ok: true; rates: Rate[]; problems: Problem[] } | Failure;

// The list goes back to 1994, when the unit was the ECU. Rows are checked one by one, so a bad one costs only itself.
const history = z.array(z.object({ currencyIso: z.string(), refCurrencyIso: z.string(), amount: z.unknown(), dateStart: z.string() }));

/** Checks one currency's answer and picks out the months we need. Pure, so every case can be tested. */
export function readRates(currency: Currency, body: unknown): Rates {
  const read = history.safeParse(body);
  if (!read.success || read.data.some((row) => row.currencyIso !== currency)) return invalid(`The answer wasn't a list of monthly ${currency} rates.`);
  const rates: Rate[] = [], problems: Problem[] = [], [low, high] = PLAUSIBLE[currency];
  for (const { refCurrencyIso, amount, dateStart } of read.data) {
    const [, month, year] = dateStart.match(/^01\/(0[1-9]|1[0-2])\/(\d{4})$/) ?? [];
    if (!year) { problems.push({ commodity: currency, problem: "has a month we can't read" }); continue; }
    if (`${year}-${month}` < FIRST_MONTH) continue;
    if (refCurrencyIso !== "EUR" || typeof amount !== "number" || !(amount >= low && amount <= high)) {
      problems.push({ commodity: currency, month: `${year}-${month}`, problem: "doesn't have a believable rate against the euro" });
      continue;
    }
    rates.push({ currency, month: `${year}-${month}-01`, per_euro: amount });
  }
  if (new Set(rates.map((rate) => rate.month)).size !== rates.length) return invalid(`The answer gave two ${currency} rates for one month.`);
  return rates.length > 0 ? { ok: true, rates, problems } : invalid(`There were no usable ${currency} rates.`);
}

/** Every rate needed to put a reference price into naira. One without the other is no use, so either failing fails both. */
export async function fetchRates(get?: typeof fetch, pauseMs?: number): Promise<Rates> {
  const answers = await Promise.all(CURRENCIES.map(async (currency): Promise<Rates> => {
    const answer = await ask("the European Commission", { url: ratesUrl(currency), accept: "application/json", largest: 500_000 }, { get, pauseMs });
    if (!answer.ok) return { ...answer, reason: answer.reason.replace(/^the/, "The") };
    const json = parsed(answer.text);
    return json.ok ? readRates(currency, json.body) : json;
  }));
  const failed = answers.find((answer) => !answer.ok);
  if (failed) return failed;
  const good = answers.filter((answer) => answer.ok);
  return { ok: true, rates: good.flatMap((answer) => answer.rates), problems: good.flatMap((answer) => answer.problems) };
}
