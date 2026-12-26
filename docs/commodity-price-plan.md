# Commodity prices: investigation and plan

24 December 2026. **This is the plan as reviewed. It has since been built with corrections**, so for what exists now
read [commodity-prices.md](commodity-prices.md). The main differences: soybeans use code `1201`; prices are written only by
the server with the service-role key; the grace period is 30 days, not 14; and implausible figures are held for review
instead of being left out.

Each statement is marked where it matters: **Confirmed** (I saw it in the provider's own data or pages today),
**Reported** (a search result or third party says so), **Assumption** or **Recommendation**.

## Recommendation in short

Use **one provider, Eurostat**, for all three commodities. This replaces my earlier IMF recommendation.

| Transaction | Reference to show | Latest (October 2026) | How comparable |
|---|---|---|---|
| Alpha, sesame | Average value of **Nigerian** sesame entering the EU | €1,168.13 per tonne, on 1,203 t | Good: same product, same origin |
| Horizon, soybeans | Average value of soybeans entering the EU from all other countries | €476.34 per tonne, on 919,822 t | Fair: same product, mostly not Nigerian |
| Meridian, lithium | Average value of lithium carbonate entering the EU | €16,540.04 per tonne, on 947 t | **Poor: a refined chemical, not ore** |

Why Eurostat:

- It is the only free source I found with current figures for Nigerian sesame.
- One request returns all three, so there is one format, one licence and one kind of failure to handle.
- Its licence allows commercial reuse without asking. The IMF asks commercial users to request permission.

The trade-off: these are **average import values** (total value divided by total weight), not quoted market prices.
Prudent must say so on screen.

## 1. Sources compared

| Source | Sesame | Soybeans | Lithium | Type and place | Frequency | Access |
|---|---|---|---|---|---|---|
| **Eurostat** trade data ([dataset DS-045409](https://ec.europa.eu/eurostat/api/comext/dissemination/statistics/1.0/data/DS-045409?format=JSON&freq=M&reporter=EU27_2020&partner=NG&product=120740&flow=1&indicators=VALUE_IN_EUROS&indicators=QUANTITY_IN_100KG&sinceTimePeriod=2025-10)) | **Yes, from Nigeria** | Yes. From Nigeria there is too little trade to use | Carbonate and hydroxide. No separate code for ore | Import value and weight at the EU border | Monthly, about 46 days after month end | Free, no key |
| **IMF** commodity prices ([PCPS](https://data.imf.org/en/datasets/IMF.RES:PCPS)) | No | Yes, PSOYB, $445.17 (Nov) | Metal only, PLITH, $117,142.59 (Nov) | Global benchmark | Monthly, 11 days after month end for November | Free, no key |
| **World Bank** ([monthly file](https://www.worldbank.org/en/research/commodity-markets)) | No | Yes, $508 (Nov), US Gulf | No | Global benchmark | Monthly | Free Excel file; reading it would need a new package |
| **FAOSTAT** producer prices ([bulk file](https://bulks-faostat.fao.org/production/Prices_E_All_Data_(Normalized).zip)) | Nigeria, **last value 2013** | Nigeria, last value 2013 | No | Farm-gate price | Yearly | Free file; its API needs a login |
| **WFP** Nigerian market prices ([HDX](https://data.humdata.org/dataset/wfp-food-prices-for-nigeria)) | No (whole file searched) | No | No | Nigerian market prices, naira | Monthly | Free |
| **UN Comtrade** ([preview](https://comtradeapi.un.org/public/v1/preview/C/A/HS?reporterCode=566&period=2025&cmdCode=120740&flowCode=X&partnerCode=0)) | Nigeria's exports, yearly | Not checked | Not checked | Export value and weight | Yearly for this query | Free preview; redistribution restricted |
| **FEWS NET** | Query returned nothing | Not checked | No | African market prices | Not established | Free |
| **AFEX** (Nigerian exchange) | Reported: ₦2,300/kg on 7 August 2026 | Not checked | No | Nigerian spot price | Reported daily | No public data feed or terms found |
| **Tridge, Selina Wamucii** | Reported, and they disagree widely | Not checked | No | Mixed | Unclear | Commercial websites |
| **API Ninjas, Commodities-API** | Not found | Reported, futures | Not found | Futures | Depends on plan | Account needed; API Ninjas' free tier bars commercial use |
| **Fastmarkets, Argus** | No | Not checked | Reported: spodumene (ore concentrate) | Assessed spot price, China | Frequent | Paid |

**Not established:** FAO's FPMA tool (I found no working data address), Nigeria's statistics bureau (food price files
exist, but I didn't confirm their item list), Australia's quarterly resources report (its site didn't respond), and the
Ethiopian and Indian exchanges (not investigated).

**Cross-checks on the Eurostat figures (confirmed)**

- Sesame has a value for every month from January 2024 to October 2026, on 1,092 to 3,903 tonnes a month.
- Its 2025 average, €1,620 per tonne, is in the same range as Nigeria's own reported export value for that year.
- Soybeans moved the same way as the IMF and World Bank series between August and October 2026.
- Largest one-month move since January 2024: sesame 16%, soybeans 9%, **lithium carbonate 92%**. The lithium average
  swings with whatever small mix of shipments arrives.

## 2. Comparability and Nigerian relevance

- **Sesame.** Nigerian origin, valued at the EU border including freight and insurance, so it is higher than a Nigerian
  market price. EU purchases were about 22,000 tonnes in 2025, a minority of Nigeria's exports. *Assumption:* seed sold
  to the EU is cleaner than average, because of EU import checks.
- **Soybeans.** A world trade average, not a Nigerian price. EU imports from Nigeria itself are often under one tonne a
  month and give nonsense averages, so they must not be used.
- **Lithium.** The transaction says only "Lithium", with no grade. If Meridian sells ore or spodumene, neither free
  source prices that product:
  - IMF PLITH is 99% battery-grade lithium **metal**, above $117,000 per tonne.
  - Lithium carbonate is about €16,500 per tonne.
  - Spodumene with 6% lithium oxide was *reported* at $1,326 to $1,400 per tonne in October 2026 (Fastmarkets).

  Carbonate is closer to ore than metal is, but still roughly ten times its price. It shows market direction only.
- **All three.** Import values reflect contracts agreed earlier, so they lag today's market.

**Recommendation.** Call the panel "Market reference", never "current price" or "valuation", and show each limitation
beside the figure, not in a tooltip.

## 3. Frequency and freshness

**Confirmed:** Eurostat publishes about 46 days after the month ends
([timeliness, section 14](https://ec.europa.eu/eurostat/cache/metadata/en/ext_go_detail_sims.htm)). October's figures came
out on 16 December, exactly 46 days later.

A fixed 60-day limit would be wrong: a perfectly normal figure is already up to 77 days past its month end just before
the next release. The rule should follow the publishing calendar instead:

> The **expected month** is the latest month that ended at least 60 days ago (46 days, plus 14 days' grace).

| State | Rule | Shown as |
|---|---|---|
| Current | The figure is for the expected month or later | "October 2026, latest published" |
| Older but valid | One month behind | "October 2026. A newer month may be available" |
| Stale | Two or more months behind | "Stale: October 2026" |
| No observation | None stored | "No market reference available" |
| Provider unavailable | Last attempt got no usable answer | "Update failed on 24 Dec. Showing October 2026, saved on 16 Dec" |
| Invalid response | An answer came back but failed our checks | "Update rejected on 24 Dec. Nothing was changed" |

The last two describe the **attempt**, not the figure, so they appear next to its freshness and never replace it.
Freshness uses the observed month only, so fetching an old figure today doesn't make it current. The IMF, if ever added,
would use the same rule with its own delay.

## 4. Currency and units

**Recommendation: no conversion.** Show euros per tonne as published. Naira conversion would need a second provider and
another date to explain, and would suggest a comparison with the transaction's value that these figures can't support.

Eurostat publishes value in euros and weight in units of 100 kg. Prudent would store both totals and the resulting price
per tonne, so anyone can redo the division.

## 5. Licensing and attribution

This is my reading of the published terms, not legal advice.

| Source | Terms | Commercial product | Credit | Unresolved |
|---|---|---|---|---|
| Eurostat | [Copyright notice](https://ec.europa.eu/eurostat/help/copyright-notice) | Allowed. States that no written licence is needed | Name the source and state changes made | Exceptions cover Swiss, Liechtenstein and detailed Austrian data. We would use EU totals at 6-digit level; I read that as outside them |
| IMF | [Terms](https://www.imf.org/en/about/copyright-and-terms) | Storing and showing data is allowed with credit, but "potential commercial reuse" should be requested by email | Name, database and link | Whether Prudent counts as commercial reuse. Permission should be sought before real use |
| World Bank | [General terms](https://www.worldbank.org/en/about/legal/terms-of-use-for-datasets) | Non-commercial unless stated otherwise | Required | I couldn't open the dataset's own licence |
| UN Comtrade | [Policy](https://uncomtrade.org/docs/policy-on-use-and-re-dissemination/) | Sharing outside your organisation needs permission, apart from small amounts | Required | Not proposed |
| WFP on HDX | [CC BY-IGO](https://data.humdata.org/faqs/licenses) | Allowed | Required | Not useful: no matching commodities |

Eurostat covers all five activities in the brief: retrieving, storing, showing to signed-in users, reproducing history,
and use in a commercial product. Credit line: *"Source: Eurostat, dataset DS-045409. Price per tonne calculated by
Prudent from published value and weight."*

## 6. Database design

The existing table already has commodity, price, currency, unit, source, `is_simulated`, `observed_at` (used for the
observed month) and `fetched_at`.

| Proposed change | Why |
|---|---|
| Add `series_code`, `source_url`, `published_at` | Trace each figure to its exact series and release |
| Add `description` | Keep what was measured, where and in what grade, as it was understood when saved |
| Add `trade_value`, `trade_quantity` | Keep the two published numbers behind the calculated price |
| Require all of these on real rows and none on simulated rows | A simulated row can never pass as a real one, or the reverse |
| Require a positive, finite price that equals value divided by weight, in EUR per MT, for the first day of a month | Refuse zero, negative, NaN, wrong currency or unit, and missing months |
| Unique on series, month and publication date | The same release can't be saved twice, even by two people at once |
| Add `record_prices()`, for Prudent only | Save, check for revisions and write the audit entry together, or not at all. It also checks that each series belongs to its commodity |
| Remove the direct insert permission; refuse edits, deletions and emptying | Today a Prudent user can add a price directly **with no audit entry**. This tightens access |

**Revisions.** A changed figure is saved as a new row with its new publication date. The earlier row stays, and the
newest release is the one shown. An unchanged figure adds nothing. Eurostat says monthly figures become final around
October of the following year, so revisions will happen.

**Impact on live.** All columns are additions, and the one existing price row stays valid and untouched. One existing test
that inserts a price as the service role would need updating. Applying this to live needs your separate approval.

**The simulated $560 soybean row** stays exactly as it is. It would appear only in Prudent's price history, marked
"Simulated, not market data". It would never be used when a real figure is missing. Deleting it would gain nothing and
lose provenance.

## 7. Retrieval and failures

Prudent presses **Update prices** → the server makes one request → each commodity is checked separately → good figures
are saved and the attempt is recorded → the page shows the result. It uses the existing server actions and Supabase
session: no new packages, scheduled jobs, queues or service key.

| Problem | Behaviour |
|---|---|
| Slow or no connection | 10-second limit, then one retry. The page's own time limit would be set to 30 seconds |
| Eurostat error or outage | Nothing saved, last figure kept, failure recorded |
| Answer with no figures for the newest months | Normal: it lists November and December 2026 as empty. Use the latest month with both value and weight |
| Wrong product code | Eurostat answers with error 413. Treated as a failure |
| Changed format, label, unit or country | Rejected. Labels must match exactly |
| Implausible figure (more than 5 times, or less than a fifth of, the last one) | Held back and reported, not saved |
| One commodity bad, others good | Good ones saved, the bad one named |
| Oversized answer | Refused above 200 KB. Three years of all three is 8 KB |
| Button pressed twice | Harmless: "Already up to date" |

**Confirmed today, from this computer only:** the combined request worked 11 times out of 11, in 0.7 to 4.4 seconds.
Across all 23 valid Eurostat requests, one failed to connect and the slowest took 10.3 seconds. I saw no published rate
limit in its responses. **Not tested from Vercel**; that needs a deployment.

## 8. What people would see

- **Transaction page, all three roles:** a "Market reference" panel with the figure, unit, observed month, publication
  date, source link, freshness and limitation.
- **Prudent dashboard:** the three references, the last attempt and its result, and the **Update prices** button.
- **Investors and investees:** read-only, on their own transactions, with no button. They see the figure's age, but not
  Prudent's failed attempts.
- **Any other commodity:** "No market reference available". Never a zero, a guess or a simulated figure.

Example for Meridian:

> **€16,540.04 per tonne** · October 2026, latest published
> Lithium carbonate entering the EU, average import value
> **Not comparable with ore.** This is a refined chemical. Use it for market direction only.
> Source: Eurostat, published 16 December 2026

## 9. Boundaries, audit and tests

**Money and risk.** Prices would be stored and shown, and nothing else. They would not touch capital, exposure,
repayments, procurement deviation, alert thresholds or published reports. There would be no valuations, forecasts or
advice.

**Audit.** One entry per attempt: who, when, provider, result, failure reason, and for each saved figure its series,
month, and previous and new values. No raw responses. The log can already not be edited through the app.

**Known limit.** `record_prices()` runs with the signed-in Prudent user's rights. Someone at Prudent with the technical
skill to call it directly could submit invented figures that pass the checks. The entry would name them. Closing this
fully would need a service key or a background service, which I don't recommend for this scope.

| Test | Where it runs |
|---|---|
| Valid, missing commodity, missing month, malformed, wrong unit, wrong country, bad price, timeout, outage, implausible jump, one bad and two good | Offline, with saved copies of real answers |
| Duplicates, revisions, simulated rows kept apart, last good figure survives a failure, invalid rows refused, no edits or deletions | Offline, against the project's real SQL |
| Current, one behind, stale, the exact boundary day, late publication, old figure fetched today | Offline |
| Prudent can update; investor and investee can read but not update; nobody gains access to anything else | Offline and over HTTP |
| Exposure, alerts, thresholds and reports identical before and after an update | Offline |
| Two updates at the same moment | Real PostgreSQL in Docker |
| A real Eurostat request, saved to the offline database | Local development. **The only one that counts as a real retrieval test before deployment** |
| The same request from Vercel | After deployment |

"Partial success across providers" in the brief becomes partial success across commodities, as there is one provider.

## 10. Order of work

| Order | Essential work |
|---|---|
| 1 | Database rules and their tests |
| 2 | Eurostat request, checks and freshness rule, with tests |
| 3 | Update action and audit wording |
| 4 | Market reference panel and Prudent dashboard section |
| 5 | Full test suites, a real retrieval, and a browser check of all three roles |
| 6 | README, readiness report and limitations |

I expect this to take me under an hour of working time, not counting your reviews.

**Optional, not proposed now:** a price chart, the IMF soybean benchmark as a second source, a paid spodumene price,
naira conversion, and scheduled updates.

## 11. Open risks and decisions

**Risks**

1. A reviewer may expect a quoted market price, not an average import value. The labels and technical document should
   explain the choice.
2. The lithium reference is weak however it is sourced.
3. Reliability from Vercel is unknown until deployment.
4. The assessment brief's own wording should be checked against "average import value". I have only the build spec, which
   asks for "at least one real external source".

**Decisions for you**

1. Eurostat as the only provider, in place of the IMF. *Recommended: yes.*
2. Lithium: show carbonate with the warning, or show "No market reference available". *Recommended: show it with the
   warning.*
3. The database changes in section 6, built and tested offline first. *Recommended: yes.*

**Needing separate approval later:** applying the new rules to live, and the first real update there. That update would
permanently save genuine prices and one audit entry.
