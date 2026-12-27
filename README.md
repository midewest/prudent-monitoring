# Prudent Monitoring

Independent transaction monitoring for financed businesses. Prudent records and verifies what
investees do with investor capital; investors and investees get read-only access to the verified
picture.

Next.js (App Router), TypeScript, Supabase (Postgres, Auth, Storage), Tailwind, shadcn/ui.

For assessment: [technical document](docs/technical-document.md), [demo script](docs/demo-script.md) and
[readiness](docs/assessment-readiness.md).

## Local setup

1. `npm install`
2. Create a Supabase project. In its SQL editor run, in order: `supabase/schema.sql`,
   `supabase/storage-policies.sql`, `supabase/seed.sql`. Each is safe to re-run.
3. Create `.env.local` with these, using the values from your project's API settings:

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | The project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | The publishable (anon) key |
   | `SUPABASE_SERVICE_ROLE_KEY` | The secret (service role) key. It starts with `sb_secret_`, or is the older key labelled `service_role` |
   | `SEED_PASSWORD` | 12 or more characters you choose. It becomes the password for every demo login |

4. `npm run seed:users`
5. `npm run dev`

The demo logins are `prudent@demo.test`, `investora@demo.test`, `investorb@demo.test` and
`alpha@demo.test` (the investee). Developed with Node 24.

`.env.local` is never committed. The service-role key bypasses row-level security: keep it on the
server and never give it a `NEXT_PUBLIC_` name. The seed script and price updates use it.

## Signing in

- `src/proxy.ts` runs before every page. It renews the session when it is about to expire and sends
  signed-out visitors to `/login`. Every route is protected unless listed in `PUBLIC_PATHS`.
- `requireRole()` in `src/lib/auth/access.ts` is the check that decides access. It validates the
  user with Supabase (`getUser()`), reads their profile and redirects anyone without the role. Call
  it first in every protected page, Server Action and route handler.
- `createClient()` in `src/lib/supabase/server.ts` queries as the signed-in user, so row-level
  security applies. The one exception is saving market prices, which only the server may do: see
  [Market references](#market-references).

Prudent staff land on `/prudent`, investors on `/investor` and investees on `/investee`.

## Transactions

Every amount is worked out from stored records by `src/lib/calculations.ts`; no total is saved.
The verified volume comes only from a published report. The database refuses, for every role, a
transaction whose investor is not an investor organisation or whose investee is not an investee.

A transaction also says what the capital is for (its commercial activity) and when it starts and ends.
`update_transaction_details()` is the only way to change any of this, and only Prudent can call it:

- **The activity and dates** can be updated at any time.
- **The investee, investor, commodity, amount and unit** can be corrected until a report is published or a
  repayment recorded. After that they are fixed, because investors have been shown figures that rest on them.
- **Nobody's change is overwritten.** If a colleague has saved something since the form was opened, the
  database refuses.

## Milestones

What was agreed for a transaction, and by when. Prudent adds them. The transaction's investor and investee
see each one and how it stands: met, upcoming, overdue or withdrawn.

- **A target is measured, never ticked off.** A milestone can ask for a verified volume, or for a total
  repaid. Whether it is met follows from the published reports and recorded repayments, so reversing a
  repayment can undo it.
- **Any other milestone needs evidence.** It is completed by naming the published report that confirms it.
- **What was agreed can't be reworded, moved or deleted.** A wrong one is withdrawn, stays on the page as
  withdrawn, and a new one is added. A completion made by mistake can be reopened. Each step is audited.

## Investee businesses

`/prudent/investees` lists the financed businesses. Prudent adds them and keeps their profiles: sector,
location, registration number and contact. The business and its investors can read the profile. Creating a
login is still done by a script.

## Monitoring reports

A report moves one way: **draft**, **verified**, **published**. A verified report can go back to
draft. A published one can never change.

- **A correction is an amendment**: a new report that names the one it corrects and says why. It goes through
  the same steps. Once it is published, each report links to the other, for every party. A report can be amended
  once; after that the amendment can be amended.
- **An amendment can't undo a newer measurement.** Correcting January's report after February's was published
  leaves February's volume in place.

- **Reported and verified volumes are separate.** A report's figure stays on the report, visible only
  to Prudent, until publication. The transaction's verified volume is the only one investors see.
- **Publishing is one database transaction** (`publish_report()`): the status, the verified volume,
  the risk alert and the audit entries all change, or none do. Two reports published at once on the
  same transaction take turns, so the volume always comes from the last one.
- **Sign-off applies to what was on screen.** Verifying and publishing send the version the reviewer
  opened. If the report or its evidence has changed since, the database refuses.
- **The database checks the result as well.** A trigger rejects any verified volume that does not
  match a published report on the same transaction, whoever writes it.

### Evidence

PDF, JPEG, PNG or WebP, up to 4 MB, added while a report is a draft. The server judges the type by
the file's contents, and the private Storage bucket enforces the type and size again. The limit is
4 MB because Vercel accepts requests of up to 4.5 MB.

Links point to `/evidence/<record id>`, never to a file path. Each visit looks the record up as the
signed-in user, so row-level security decides. The server then fetches the file from the private bucket
through a signed link that never leaves it, records who opened the file, and sends it. If the visit
can't be recorded, the file isn't sent. Refused attempts are recorded too.

A file left behind by a failed upload is cleared by the next upload, once it is an hour old. The bucket
refuses to delete any file that has an evidence record.

## Repayments and exposure

Outstanding exposure is capital deployed less repayments. It is worked out each time and never
stored, so there is no second figure to fall out of step. The app adds amounts in whole kobo; the
database stores and adds exact decimals.

- **`record_repayment()` is the only way in.** The repayment and its audit entry are saved together
  or not at all. It locks the transaction first, so simultaneous repayments take turns.
- **The limit is also on the table.** For every role, repayments must be in the transaction's
  currency, can't add up to more than was deployed, and can't be changed or deleted.
- **A mistake is reversed, not edited.** `reverse_repayment()` adds a second entry that names the first,
  takes the whole amount back out and gives a reason. Exposure rises through the ordinary sum. A
  repayment can be reversed once. See [docs/financial-operations.md](docs/financial-operations.md) for
  the approach and its limits.
- **The same money can't be recorded twice by accident.** Each form has its own id, so sending it
  again returns the repayment it already recorded. It also sends the balance it showed, and is
  refused if a colleague has recorded something since.

## Risk alerts

There are two kinds, a procurement shortfall and a [fall in the market price](#prices-profit-and-price-exposure).
The rules below hold for both.

A shortfall is `(expected - verified) / expected x 100`. An alert is open while that is above the
transaction's threshold. It measures goods, not money: repayments never change an alert, and
publishing a report never changes exposure.

- **Only published measurements count.** The alert is recalculated by a trigger in the same database
  transaction as the publication, or the change of threshold or expected volume, that affects it.
- **A transaction has at most one open alert of each kind.** A newer figure refreshes it.
- **An alert closes only when the figures do**, and says why. Nobody can close one by hand, and an
  expected volume can't be removed while its alert is open.
- **Alerts are history.** None can be deleted, and a closed one can't be changed. A new shortfall raises
  a new alert.

## Recommendations

A recommendation follows from one published report, so it can't reveal a draft's findings. The
transaction's investor and investee see it at once. Its wording is then fixed. Its status moves from
open to in progress to done, and can be reopened; withdrawing is final.

## Prices, profit and price exposure

Prudent can record what a deal's goods are bought and sold for, other costs per unit, the day the prices were
agreed, and how large a market fall should raise an alert. Everyone in the transaction then sees:

- **The agreed prices beside the market's**, in naira.
- **An estimated profit and margin on the verified goods**, at the projected selling price and at the market's.
  Until something is verified it uses the expected volume, and says so.
- **Price exposure:** what the verified goods would fetch at the market price, against the principal still owed, and
  how far the price could fall before they are worth less. Overviews add this up by commodity.
- **An alert when the market price, in naira, has fallen by more than the threshold** since the month the deal was
  priced. The database raises and settles it, as it does for a shortfall.

These are estimates. They never change exposure, repayments or a verified volume. Lithium has no comparable published
price, so its deals show the planned margin only.

## Market references

Monthly figures from three official sources: EU import values for sesame, soybeans and lithium carbonate
(Eurostat), the world soybean price (IMF), and the euro's rate against the naira and the dollar (European
Commission). None is a Nigerian market price. Details, limits and the exact requests are in
[docs/commodity-prices.md](docs/commodity-prices.md).

- **Only the server can save a price.** A Prudent user asks for an update; the server asks the three sources
  and saves their figures with the service-role key, through a database function that records who asked. That key
  is used in one file, `src/lib/supabase/price-writer.ts`.
- **Nothing is made up, changed or deleted.** A figure outside the expected range is held for a person to
  review. A large change is flagged. Revisions are kept beside the originals, and failed updates are recorded.
- **Prudent can withdraw a figure from display**, and put it back, with a recorded reason each time. An update
  never brings a withdrawn figure back.
- **Simulated prices are never shown as real ones**, or used when a real one is missing.

## Audit trail and history

Database triggers write an entry for every change to a record, in the same transaction as the change.
Entries can't be changed or deleted, by any role, and the person comes from their verified session. For
market prices the server passes on the person it verified, and the database checks them again.

- **`/prudent/audit`** shows the whole log in words: who, what, which record, when and what changed. A
  transaction's page shows its latest entries and links to the rest. It reads the `audit_trail` view,
  which adds names to the log and obeys its access policy, so only Prudent sees anything.
- **Investors and investees** get a history on each of their transactions. It is put together from the
  published records they can already read, not from the log, so it holds no drafts, refused attempts or
  staff names.

## Investor and investee portals

`/investor` and `/investee` are read-only views of the same records: totals, open alerts, transactions,
milestones, published reports with their evidence, repayments and reversals, recommendations and history.
Row-level security decides what they contain. Someone else's transaction, an unpublished report and an
address that doesn't exist all get the same "not found".

An investee sees which investor can read each of its transactions, by name only. Neither side can change
that: the investee's account has no way to end the investor's access, on the page or in the database.

## Tests

`npm run test:run` covers the calculations, sign-in, the portal's queries and actions, and the
database rules. The SQL files are applied to an in-process Postgres
([PGlite](https://pglite.dev)) with stand-ins for Supabase's roles, `auth.uid()` and storage tables,
so the tests need no network or Supabase project. They do not cover Supabase's own Auth, API or
Storage servers. `npm run test:e2e` covers Auth and the API.

`npm run test:race` proves that simultaneous sign-offs, repayments and alert changes take turns.
PGlite allows one connection, so this starts a throwaway Postgres in Docker, which must be running,
and removes it afterwards.

`npm run test:e2e` signs in to a running copy of the app as the real demo users. Start it first with
`npm run build` and `npm start`, or set `APP_URL` to test a deployment. It changes no data. Supabase
limits sign-ins from one address, so leave five minutes between runs.

## Hosting region

The app should run next to its database. A page makes one trip to the browser but several to
Supabase, one after another: check the user, read their profile, then load the data.

The Supabase project is in AWS `eu-west-1` (Ireland). Vercel regions compared with it:

| Vercel region | AWS region | Trips to the database |
|---|---|---|
| `dub1` Dublin | `eu-west-1` | Same region |
| `lhr1` London | `eu-west-2` | Nearest alternative |
| `cpt1` Cape Town | `af-south-1` | Nearest Vercel region in Africa, but each trip goes to Europe |
| `iad1` Washington, D.C. | `us-east-1` | Vercel's default. Each trip crosses the Atlantic |

Recommendation: `dub1`, set explicitly because the default is `iad1`. Check it against
[Vercel's region list](https://vercel.com/docs/regions) again before deploying.

## Known limits

See also the limits of [financial operations](docs/financial-operations.md) and of
[evidence handling](docs/hardening-checklist.md), and the overall
[assessment readiness](docs/assessment-readiness.md).

- **Signing out is not global token revocation.** Signing out ends that session: the app checks
  every request with Supabase and refuses it from then on, including from a copied cookie. The
  access token itself cannot be revoked. If someone had copied it, Supabase's own API would accept
  it until it expires (one hour by default), still limited by row-level security to what that user
  could see. Sessions on other devices stay signed in. To shorten the window, lower the JWT expiry
  in Supabase. See [Supabase's sign-out guide](https://supabase.com/docs/guides/auth/signout).
- **No market reference is a Nigerian market price**, and the lithium one is not comparable with ore. See [their limits](docs/commodity-prices.md#limits).
- **There is no rate limit of our own.** Supabase limits sign-in attempts.
