# Commodity prices

27 December 2026. Three official sources: Eurostat, the IMF and the European Commission's exchange rates.

This describes what was built. The investigation behind it is in
[commodity-price-plan.md](commodity-price-plan.md). Where the two differ, this one is right.

## What the figures are

| Commodity | Source and series | What it is | Latest | Compared with deals |
|---|---|---|---|---|
| Sesame | Eurostat `120740`, origin `NG` | Average value of EU imports from Nigeria | €1,168.13, October 2026 | Yes |
| Soybeans | IMF `G001.PSOYB.USD.M` | World price, from the nearest Chicago futures contract | US$445.17, November 2026 | Yes |
| Soybeans | Eurostat `1201`, all countries outside the EU | Average value of EU imports | €476.35, October 2026 | No, shown beside the IMF's |
| Lithium | Eurostat `283691`, all countries outside the EU | Average value of lithium carbonate imports | €16,540.04, October 2026 | No: carbonate isn't ore |

All are per tonne. **None is a Nigerian market price.** Eurostat's are what the EU paid for a month's imports,
divided by their weight.

- Eurostat's soybeans use the 4-digit code. `120100` returns no figures at all.
- Any other commodity, including "Lithium ore", shows "There is no market reference".

## What they are used for

1. **Comparison.** A deal's agreed purchase and projected selling prices are shown beside the reference, in naira.
2. **Estimated profit and margin** at the reference price, next to the same at the projected selling price.
3. **Price exposure:** what the verified goods would fetch, against the principal still owed.
4. **Price alerts.** The database raises one when the reference, in naira, has fallen by more than the deal's own
   threshold since the month its prices were agreed. It closes when that is no longer so, and says why. Nobody can
   open or close one by hand.

They never change exposure, repayments, a verified volume or a report. Only figures on display count: a held, rejected
or withdrawn one can't raise an alert, and withdrawing one works the alerts out again.

**In naira.** A price is converted at the official rate **for its own month**, so an old price isn't mixed with today's
rate. Dollars go through the euro, as the Commission publishes both against it. If a month has no rate it is left out.
Because the comparison is in naira, a stronger naira can raise an alert while the world price is steady. That is
intended: it is what the goods are worth in the deal's own currency.

## The requests

One press asks all three at once. The requests are fixed, and nothing in them comes from the browser. If one source
fails, the others are still saved, and the page says which failed.

### Eurostat

```
https://ec.europa.eu/eurostat/api/comext/dissemination/statistics/1.0/data/DS-045409
  ?format=JSON&freq=M&reporter=EU27_2020
  &partner=NG&partner=EXT_EU27_2020
  &product=120740&product=1201&product=283691
  &flow=1&indicators=VALUE_IN_EUROS&indicators=QUANTITY_IN_100KG
  &sinceTimePeriod=2024-01
```

Price per tonne = value in euros / (quantity / 10), because ten units of 100 kg make a tonne. For
sesame in October 2026: 1,404,935 / (12,027.19 / 10) = 1,168.1324.

An answer is used only if its layout, dataset, frequency, direction, units and the names of each product
and origin are what we expect. Months that Eurostat lists but hasn't published yet are skipped. A month
with only a value or only a weight is reported, and never filled in. If one commodity is missing, the
others are still saved.

A dropped connection, a 15-second silence or a fault at Eurostat's end is retried once. A saved copy of
the real answer is in `src/test/fixtures/`, and the tests use it.

Licence: reuse is allowed, commercial use included, if the source is credited and changes are stated.
Each figure does both.

### IMF, Primary Commodity Prices

```
https://api.imf.org/external/sdmx/2.1/data/IMF.RES,PCPS/G001.PSOYB.USD.M?startPeriod=2024-01
```

The answer is used only if its publisher, dataset, country, commodity, currency and scale are what we expect. The
price is saved as published, in US dollars per tonne. The IMF's lithium series isn't used, because its unit isn't
documented.

Licence: the IMF asks for credit, which each figure gives, and **for permission before commercial use**
(copyright@imf.org). That is needed before this goes into production.

### Exchange rates, European Commission (InforEuro)

```
https://ec.europa.eu/budg/inforeuro/api/public/currencies/NGN?lang=EN     and the same for USD
```

One official rate a month, since January 2024. A saved rate is never changed: if a different one is published later, the
saved one is kept and the difference is reported. Licence: CC BY 4.0.

## The only way a price gets in

1. A Prudent user presses **Update market data**. The browser sends no figures.
2. The server checks who they are with `getUser()`, and that they are Prudent.
3. The server fetches and checks each source's answer itself.
4. The server calls `record_price_update()`, and `record_exchange_rates()` for the rates, with the service-role key, naming that user.
5. The database checks again that the user is Prudent, works out a Eurostat price from its published
   value and weight, saves only what is new, and writes the audit entry. All of it happens or none does.

**No signed-in user can write a price, not even Prudent.** The service-role key can't write to the table
directly either, so nothing gets in without an audit entry.

**The audit entry names the person.** For every update, review, withdrawal and reinstatement, `actor_id` is
the Prudent user and `actor_role` is `authenticated`, the same as for anything else they do. The role that
ran the function for them is kept apart, as `executed_as` in the entry's details: `service_role` from the
app, or `postgres` if someone ran it from the database.

**The key** is `SUPABASE_SERVICE_ROLE_KEY`, read in one file, `src/lib/supabase/price-writer.ts`:

- That file starts with `import "server-only"`. The build was tried with it imported into browser code,
  and refused.
- It offers four calls (update prices, update rates, review, withdraw) and never hands out the client itself.
- Only error codes leave it. A key pasted with a line break is quoted in full by the client's own error
  message, so messages are never logged or shown.
- Without the key, prices can still be read. The update button says updates aren't set up.

Investors and investees can read published figures only. Held, rejected, withdrawn and simulated ones are
hidden from them by row-level security, not just by the page.

## Two separate checks

| Check | Rule | What happens |
|---|---|---|
| Plausible range | Sesame €250 to €9,000 per tonne, soybeans 90 to 2,000 in euros (Eurostat) or dollars (IMF), lithium carbonate €2,000 to €85,000 | **Held.** Saved in full, hidden from investors and investees until a person accepts it |
| Unusual change | More than 30% up or down from the figure before | **Flagged.** Still visible, marked as unreviewed, until a person accepts or rejects it |

The ranges are about a quarter of the lowest and four times the highest figure since January 2024. They
catch a wrong unit or a misplaced decimal. A figure can fail either check, both or neither.

Lithium's 91.8% rise in April 2025 is flagged and stays visible. The first update flags five months, all
lithium. Sesame and soybeans haven't moved more than 16% in a month since January 2024.

A decision needs a reason, which only Prudent sees. It can be changed later, and each decision is in the
audit log.

## Withdrawing a figure

Prudent can take a figure that isn't flagged off display, and put it back. A flagged one is accepted or
rejected instead.

| | Rejected | Withdrawn |
|---|---|---|
| Applies to | Flagged figures | Real figures with no flag |
| Means | A person judged the figure shouldn't be used | It is off display. It doesn't say Eurostat is wrong |
| Kept in | `review_decision` | `withdrawn_at`, a separate column |
| Undone by | Accepting it | Reinstating it |

- Both need a reason. The audit log records who, when, which price and why, for each withdrawal and each
  reinstatement. The figure itself never changes.
- **An update can't bring it back.** The same figure adds nothing. If Eurostat publishes a different one and
  later returns to the first, that is saved but stays off display, and the update says so. Rejected figures
  are treated the same way.
- **A different figure for that month is shown**, because it is a new observation nobody has withdrawn.
- The reference then shows the latest figure still on display, under its own month and publication date. If
  the month has an earlier release, that is the one shown, and it can be withdrawn too.
- If two people decide at once, the first decision counts and the second person is told.

## How old a figure is

Eurostat publishes about **46 days** after a month ends, and the IMF about **20**. The grace period is **30 days**, raised from 14.
That is one full publishing cycle, so a late release never makes a normal figure look out of date.

A month from Eurostat is therefore due 76 days after it ends, and one from the IMF after 50. Eurostat's October 2026 is due by 15 January 2027.

| State | Rule | With September the latest saved |
|---|---|---|
| Current | The latest month due, or newer | Until 14 January, even if October's figures are 29 days late |
| Older | One month behind | 15 January to 13 February |
| Out of date | Two or more behind | From 14 February |

Only the month a figure covers counts. Fetching an old figure today doesn't make it current. How the last
update went is shown separately, to Prudent only.

## The database change

The first part (Eurostat, reviews and withdrawals) was applied to live on 26 December 2026, from
[commodity-price-migration.sql](commodity-price-migration.sql). [live-baseline.md](live-baseline.md) and
[commodity-price-live-check.sql](commodity-price-live-check.sql) belong to that step, and so does
[commodity-price-rollback.sql](commodity-price-rollback.sql): don't run it after `release.sql`.

The second source, exchange rates, agreed prices and price alerts are part of [release.sql](release.sql), with
everything else in this version. It is one transaction that runs `supabase/schema.sql` and `supabase/seed.sql`, and
applies nothing if any saved record would change.

To pause updates without losing anything, remove the server's right to call the functions. Saved prices stay
readable, and running `schema.sql` again ends the pause:

```sql
revoke execute on function public.record_price_update(uuid, text, text, timestamptz, jsonb, jsonb, text) from service_role;
revoke execute on function public.record_exchange_rates(uuid, text, text, jsonb, jsonb, text) from service_role;
```

## Revisions

A changed figure is a new row beside the old one, saved only from a newer release. Different figures from
the same release or an older one are refused and reported. The newest release is the one shown. If that
one is held or rejected, the last good figure stays, with its own month and publication date.

## Limits

- **Not a Nigerian market price.** Eurostat's figures include freight and insurance to the EU border, and reflects
  contracts agreed earlier.
- **Lithium is weak.** Carbonate is a refined chemical. No free source found prices ore or spodumene.
- **Very little soybean trade here is Nigerian**: 0.01% by weight since January 2024.
- **The IMF's soybean price is for United States soybeans**, before freight to anywhere else.
- **Estimates assume every unit sells at one price.** They leave out tax and the cost of finance.
- **A deal measured in bags or crates can't be compared**, because those have no fixed weight.
- Updates happen when someone presses the button. Nothing runs on a schedule.
- An attempt can't be recorded in the audit log if the database can't be reached, or if the key isn't set.
- A figure is checked when it is saved. If the month before is revised later, its flag isn't worked out
  again.
- Whoever holds the service-role key can call the update functions with invented figures. The entry would
  name a Prudent user. Keep the key on the server only.
