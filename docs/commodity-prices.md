# Commodity prices

26 December 2026. **Built, tested offline, applied to the live database and deployed.** The first update from
Eurostat on live hasn't been run yet.

This describes what was built. The investigation behind it is in
[commodity-price-plan.md](commodity-price-plan.md). Where the two differ, this one is right.

## What the figures are

They are **average import values**: what the EU paid for a month's imports of a product, divided by
their weight. They are not quoted market prices, and not Nigerian prices.

| Transaction commodity | Eurostat product | Origin | October 2026 |
|---|---|---|---|
| Sesame | `120740` sesame seeds | `NG` Nigeria | €1,168.13 per tonne |
| Soybeans | `1201` soya beans | `EXT_EU27_2020` all countries outside the EU | €476.35 per tonne |
| Lithium | `283691` lithium carbonates | `EXT_EU27_2020` all countries outside the EU | €16,540.04 per tonne |

- Soybeans use the 4-digit code. `120100` returns no figures at all.
- Any other commodity, including "Lithium ore", shows "There is no market reference".
- They are shown for information only. No calculation reads them: not exposure, repayments, risk alerts
  or reports.

## The request

There is one fixed request. Nothing in it comes from the browser.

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

## The only way a price gets in

1. A Prudent user presses **Update from Eurostat**. The browser sends no figures.
2. The server checks who they are with `getUser()`, and that they are Prudent.
3. The server fetches and checks Eurostat's answer itself.
4. The server calls `record_price_update()` with the service-role key, naming that user.
5. The database checks again that the user is Prudent, works out the price from the published value and
   weight, saves only what is new, and writes the audit entry. All of it happens or none does.

**No signed-in user can write a price, not even Prudent.** The service-role key can't write to the table
directly either, so nothing gets in without an audit entry.

**The audit entry names the person.** For every update, review, withdrawal and reinstatement, `actor_id` is
the Prudent user and `actor_role` is `authenticated`, the same as for anything else they do. The role that
ran the function for them is kept apart, as `executed_as` in the entry's details: `service_role` from the
app, or `postgres` if someone ran it from the database.

**The key** is `SUPABASE_SERVICE_ROLE_KEY`, read in one file, `src/lib/supabase/price-writer.ts`:

- That file starts with `import "server-only"`. The build was tried with it imported into browser code,
  and refused.
- It offers three calls (update, review, withdraw) and never hands out the client itself.
- Only error codes leave it. A key pasted with a line break is quoted in full by the client's own error
  message, so messages are never logged or shown.
- Without the key, prices can still be read. The update button says updates aren't set up.

Investors and investees can read published figures only. Held, rejected, withdrawn and simulated ones are
hidden from them by row-level security, not just by the page.

## Two separate checks

| Check | Rule | What happens |
|---|---|---|
| Plausible range | Sesame €250 to €9,000 per tonne, soybeans €90 to €2,000, lithium carbonate €2,000 to €85,000 | **Held.** Saved in full, hidden from investors and investees until a person accepts it |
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

Eurostat publishes about **46 days** after a month ends. The grace period is **30 days**, raised from 14.
That is one full publishing cycle, so a late release never makes a normal figure look out of date.

A month is therefore due 76 days after it ends. October 2026 is due by 15 January 2027.

| State | Rule | With September the latest saved |
|---|---|---|
| Current | The latest month due, or newer | Until 14 January, even if October's figures are 29 days late |
| Older | One month behind | 15 January to 13 February |
| Out of date | Two or more behind | From 14 February |

Only the month a figure covers counts. Fetching an old figure today doesn't make it current. How the last
update went is shown separately, to Prudent only.

## The database change

The file to run on live is [commodity-price-migration.sql](commodity-price-migration.sql). It is one
transaction that checks itself and applies all of it or none. `supabase/schema.sql` has the same rules and
stays safe to re-run: both were shown to give the same database.
[commodity-price-migration.diff](commodity-price-migration.diff) shows what changed in `schema.sql`.

| Change | Effect on live |
|---|---|
| 12 new columns and one calculated one (`is_published`) on `commodity_prices` | Additions only. The simulated soybean row keeps every value it has |
| Rules on each row: a real price must carry its source and equal value over weight, and a simulated one can't carry a source | The existing row already meets them |
| One row per series, month and release | None today |
| Prices can't be edited, deleted or emptied, by any role. Only the decision to show it can change | The simulated row can no longer be removed |
| New: `record_price_update()`, `review_price()` and `set_price_withdrawn()`, for the service role only | None until the app calls them |
| **Removed:** Prudent's and the service role's right to add prices directly | Tighter. Nothing uses it |
| **Changed:** investors and investees read published prices only | They can no longer read the simulated row through the API. No page ever showed it to them |

No other table, record, policy or function changes. It was rehearsed twice on a copy of live's rules:
every other record was identical afterwards.

**Order matters.** Apply it before using the new app with live. Until then the Market references page
gives an error, and transaction pages say the reference couldn't be loaded.

### Applying it to live

Each step needs the one before it to pass. The commands connect as the database owner, so the person who
owns the project runs them and types the password. `HOST` is under **Connect**, **Session pooler** in the
Supabase dashboard.

1. **Back up** the `public` and `private` schemas, which hold everything the change touches. Logins, uploaded
   files and the rules on them aren't in this copy, and the change doesn't touch them.

   ```powershell
   docker run --rm -it -e PGSSLMODE=require -v "$HOME\prudent-backups:/backup" postgres:17-alpine pg_dump -h HOST -p 5432 -U postgres.qtqegdyhoqmjbcruocav -d postgres -W -Fc --schema=public --schema=private -f /backup/before-prices.dump
   ```
2. **Prove the backup works.** Restore it into a separate offline PostgreSQL 17. All 11 tables must be in it,
   the records must match what was recorded on live, and the rules must match the project's own. Apply the
   change and the rollback to that copy. Note the file's size and SHA-256.
3. **Fill in the check.** [commodity-price-live-check.sql](commodity-price-live-check.sql) compares records, rules and
   security settings. [live-baseline.md](live-baseline.md) says where each value comes from and what it can't see.
   Most of the app's values are from the backup of 25 December 2026, 04:34 (108,942 bytes, SHA-256
   `ecfa838e5a29f1e5aa1073e65abfb4ab0253eb8db3f777a731cee8e33f4b5ff1`). If live is used after that, the check
   answers STOP. Take a new backup **under a new file name** and repeat steps 2 and 3: the command empties
   the old file before it connects.
4. **Stop for approval.** A good backup isn't permission to change live.
5. **Check live** and save the result as `before.txt`. The command is in [live-baseline.md](live-baseline.md). The
   answer must be "Before the migration".
6. **Apply the change:**

   ```powershell
   docker run --rm -it -e PGSSLMODE=require -v "${PWD}\docs:/sql:ro" postgres:17-alpine psql -h HOST -p 5432 -U postgres.qtqegdyhoqmjbcruocav -d postgres -W -X -v ON_ERROR_STOP=1 -f /sql/commodity-price-migration.sql
   ```

   It must print `COMMIT`.
7. **Check live again** and save it as `after.txt`. The answer must be "After the migration". Compare the two
   files. Only `commodity_prices` and its functions may differ. Anything else means stop.

Updating prices and deploying are separate decisions.

### Going back

It depends on whether a real price has been saved.

- **None saved yet:** run [commodity-price-rollback.sql](commodity-price-rollback.sql). It takes out everything
  the change added and leaves the simulated row and the audit log as they were. Two things stay out. Nobody gets
  back the right to write prices directly, because that left no audit entry. Investors and investees still
  can't read the simulated row, which the old rule let them do through the API. The check then answers
  "After the rollback".
- **Real prices saved:** that file refuses to run. Pause updates instead, by removing the server's right to
  call the function. Saved prices stay readable, and reviews and withdrawals still work.
  Running `schema.sql` again ends the pause:

  ```sql
  revoke execute on function public.record_price_update(uuid, text, text, timestamptz, jsonb, jsonb, text) from service_role;
  ```

Both were tested offline. The new app needs the change, so its price pages show errors after a full rollback.

## Revisions

A changed figure is a new row beside the old one, saved only from a newer release. Different figures from
the same release or an older one are refused and reported. The newest release is the one shown. If that
one is held or rejected, the last good figure stays, with its own month and publication date.

## Limits

- **Not a market price.** Each figure includes freight and insurance to the EU border, and reflects
  contracts agreed earlier.
- **Lithium is weak.** Carbonate is a refined chemical. No free source found prices ore or spodumene.
- **Very little soybean trade here is Nigerian**: 0.01% by weight since January 2024.
- Updates happen when someone presses the button. Nothing runs on a schedule.
- An attempt can't be recorded in the audit log if the database can't be reached, or if the key isn't set.
- A figure is checked when it is saved. If the month before is revised later, its flag isn't worked out
  again.
- Whoever holds the service-role key can call the update function with invented figures. The entry would
  name a Prudent user. Keep the key on the server only.
