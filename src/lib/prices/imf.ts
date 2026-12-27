import { ask, invalid, type Problem } from "./ask";
import { check, hadEnded, isMonth, noneUsable, usable, type Answer, type Observation } from "./observation";
import { FIRST_MONTH, IMF, IMF_FLOW } from "./references";

/** The one request the app makes to the IMF: the world price of each reference, every month since January 2024. */
export const IMF_URL = `https://api.imf.org/external/sdmx/2.1/data/${IMF_FLOW}/G001.${IMF.map((r) => r.indicator).join("+")}.USD.M?startPeriod=${FIRST_MONTH}`;

/** The attributes of one XML tag. The answer is data in attributes alone, so a full XML reader isn't needed. */
const attributes = (tag: string) => Object.fromEntries([...tag.matchAll(/([\w:]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));

/** Checks an answer from the IMF and picks out each reference. Pure, so every case can be tested. */
export function readImf(xml: string): Answer {
  const dataset = attributes(xml.match(/<message:DataSet\s[^>]*>/)?.[0] ?? "");
  const updated = new Date(dataset.UPDATE_DATE ?? "");
  if (dataset.PUBLISHER !== "IMF" || !/^IMF\.RES_PCPS_/.test(dataset["ss:structureRef"] ?? "") || Number.isNaN(updated.getTime())) {
    return invalid("The answer wasn't the IMF's commodity price data in the format we expect.");
  }
  const series = [...xml.matchAll(/<Series\s([^>]*)>([\s\S]*?)<\/Series>/g)].map(([, head, body]) => ({ ...attributes(head), body }) as Record<string, string>);

  const observations: Observation[] = [], problems: Problem[] = [];
  for (const reference of IMF) {
    const { commodity, indicator } = reference;
    const own = series.filter((s) => s.INDICATOR === indicator);
    // SCALE is the power of ten the figures are in, so anything but 0 would make every price wrong.
    if (own.length !== 1 || own[0].COUNTRY !== "G001" || own[0].DATA_TRANSFORMATION !== "USD" || own[0].FREQUENCY !== "M" || own[0].SCALE !== "0") {
      problems.push({ commodity, problem: "wasn't in the answer as a monthly world price in US dollars" });
      continue;
    }
    const found: Observation[] = [], months = [...own[0].body.matchAll(/<Obs\s([^>]*?)\/?>/g)].map(([, tag]) => attributes(tag))
      .map((obs) => ({ month: (obs.TIME_PERIOD ?? "").replace("-M", "-"), price: Number(obs.OBS_VALUE || "x") }))
      .toSorted((a, b) => a.month.localeCompare(b.month));
    for (const [i, { month, price }] of months.entries()) {
      if (!isMonth(month) || months[i + 1]?.month === month) { problems.push({ commodity, problem: "has a month we can't read, or the same month twice" }); continue; }
      if (!usable(price)) { problems.push({ commodity, month, problem: "doesn't have a price above zero" }); continue; }
      if (!hadEnded(month, updated)) { problems.push({ commodity, month, problem: "hadn't ended when this was published" }); continue; }
      found.push(check(reference, month, { quoted_price: Math.round(price * 10_000) / 10_000 }, found.at(-1)));
    }
    if (found.length === 0) problems.push({ commodity, problem: "has no figures in the answer" });
    observations.push(...found);
  }
  if (observations.length === 0) return invalid(noneUsable(problems));
  return { ok: true, publishedAt: updated.toISOString(), observations, problems };
}

/** Every figure the IMF has for the references, checked. Never throws. */
export async function fetchImf(get?: typeof fetch, pauseMs?: number): Promise<Answer> {
  const answer = await ask("the IMF", { url: IMF_URL, accept: "application/xml", largest: 500_000 }, { get, pauseMs });
  return answer.ok ? readImf(answer.text) : { ...answer, reason: answer.reason.replace(/^the/, "The") };
}
